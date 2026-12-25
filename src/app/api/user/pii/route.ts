import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { getUserSnap, mergeUserProfile } from '@/lib/auth/repository.server';
import { adminDb } from '@/lib/firebase/admin';
import { CPF_IN_OTHER_ACCOUNT, CPF_IN_OTHER_ACCOUNT_CODE, cpfInOtherAccount } from '@/lib/orders/cpfDono';
import { CPF_LOCKED_MESSAGE, hasEverPaidOrder } from '@/lib/orders/cpfLock';
import { readJson } from '@/lib/platform/body';
import { piiPatch, readPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { esperarRespostaMinima } from '@/lib/platform/respostaMinima';
import { getClientIp, tooManyRequests, verifyAuth } from '@/lib/platform/security';
import { onlyDigits } from '@/lib/shared/masks';
import { validateCpf, validatePhone } from '@/lib/validation/signup';

/** Trocas de CPF por dia: por conta e por IP (convidado é de graça). */
const CPF_CHANGES_PER_UID = 5;
const CPF_CHANGES_PER_IP = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Piso da resposta quando o CPF muda: o "já é de outra conta" e o "gravado"
 * saem no mesmo tempo, senão a demora da busca dizia se o CPF comprou aqui.
 */
export const CPF_CHANGE_MIN_MS = 900;

/**
 * CPF e telefone do próprio perfil. Ficam criptografados no banco (ver
 * lib/platform/piiCrypto.ts), então o checkout e o perfil leem e gravam por aqui, e
 * não direto no Firestore.
 */
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;
  // Senha usada direto no Firebase, sem a checagem do site: não mostra.
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  // O perfil e o checkout leem uma vez por página: o teto só segura quem
  // fica pedindo sem parar (cada leitura abre o CPF e custa leitura no banco).
  const key = `user-pii-read:${auth.decoded.uid}`;
  if (!(await rateLimit(key, 60, 10 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(key));
  const snap = await getUserSnap(auth.decoded.uid);
  const pii = readPii(snap.data());
  // cpfLocked: o checkout e o perfil mostram o CPF só para leitura.
  const cpfLocked = !!pii.cpf && (await hasEverPaidOrder(auth.decoded.uid));
  return NextResponse.json({ ...pii, cpfLocked }, { headers: { 'Cache-Control': 'private, no-store' } });
}

const schema = z
  .object({
    cpf: z.string().max(20).optional(),
    phone: z.string().max(30).optional(),
  })
  .strict();

export async function PUT(req: NextRequest) {
  const auth = await verifyAuth(req, { allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;
  // Nem trocar: com a senha vazada, dava para pôr o próprio telefone na conta
  // de outra pessoa (e receber o que a loja manda sobre os pedidos dela).
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  if (!(await rateLimit(`user-pii:${auth.decoded.uid}`, 30, 10 * 60 * 1000))) {
    return tooManyRequests(
      rateLimitRetryAfter(`user-pii:${auth.decoded.uid}`),
      'Muitas alterações. Aguarde alguns minutos.',
    );
  }
  const parsed = schema.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 });

  const values: { cpf?: string; phone?: string } = {};
  if (parsed.data.cpf !== undefined) {
    const r = validateCpf(parsed.data.cpf);
    if (!r.ok) return NextResponse.json({ error: r.error, field: 'cpf' }, { status: 400 });
    values.cpf = r.value;
  }
  if (parsed.data.phone !== undefined) {
    const r = validatePhone(parsed.data.phone);
    if (!r.ok) return NextResponse.json({ error: r.error, field: 'phone' }, { status: 400 });
    values.phone = r.value;
  }
  if (!Object.keys(values).length) return NextResponse.json({ ok: true });

  const uid = auth.decoded.uid;
  let started: number | null = null;
  if (values.cpf !== undefined) {
    // Depois da primeira compra paga o CPF não muda (nem some): ver
    // lib/orders/cpfLock.ts. Primeiro CPF e o mesmo CPF de novo passam.
    const current = onlyDigits(readPii((await getUserSnap(uid)).data()).cpf);
    if (current && current !== values.cpf && (await hasEverPaidOrder(uid))) {
      return NextResponse.json({ error: CPF_LOCKED_MESSAGE, field: 'cpf', code: 'CPF_LOCKED' }, { status: 409 });
    }
    // CPF novo na conta: o CPF tem dona (lib/orders/cpfDono.ts). Quem sabe
    // o CPF de outra pessoa não grava no próprio perfil para travar a
    // dona no teto de peças e no cupom. O mesmo CPF de novo (o checkout
    // grava a cada compra) não conta no limite nem consulta.
    if (values.cpf && current !== values.cpf) {
      const ip = getClientIp(req);
      const byUid = `user-pii-cpf:${uid}`;
      const byIp = `user-pii-cpf-ip:${ip}`;
      if (!(await rateLimit(byUid, CPF_CHANGES_PER_UID, DAY_MS))) {
        return tooManyRequests(
          rateLimitRetryAfter(byUid),
          'Muitas trocas de CPF. Tente de novo amanhã ou fale com a loja.',
        );
      }
      if (!(await rateLimit(byIp, CPF_CHANGES_PER_IP, DAY_MS))) {
        return tooManyRequests(
          rateLimitRetryAfter(byIp),
          'Muitas trocas de CPF. Tente de novo amanhã ou fale com a loja.',
        );
      }
      started = Date.now();
      if (await cpfInOtherAccount(values.cpf, uid)) {
        await esperarRespostaMinima(started, CPF_CHANGE_MIN_MS);
        // Sem e-mail nem nada da outra conta.
        return NextResponse.json(
          { error: CPF_IN_OTHER_ACCOUNT, field: 'cpf', code: CPF_IN_OTHER_ACCOUNT_CODE },
          { status: 409 },
        );
      }
    }
  }

  await mergeUserProfile(uid, piiPatch(values));
  if (started !== null) await esperarRespostaMinima(started, CPF_CHANGE_MIN_MS);
  return NextResponse.json({ ok: true });
}
