import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminDb } from '@/lib/firebase/admin';
import { tooManyRequests, verifyAuth } from '@/lib/security';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { piiPatch, readPii } from '@/lib/piiCrypto';
import { validateCpf, validatePhone } from '@/lib/validation/signup';
import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { readJson } from '@/lib/body';
import { CPF_LOCKED_MESSAGE, hasEverPaidOrder } from '@/lib/orders/cpfLock';

/**
 * CPF e telefone do próprio perfil. Ficam criptografados no banco (ver
 * lib/piiCrypto.ts), então o checkout e o perfil leem e gravam por aqui, e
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
  if (!await rateLimit(key, 60, 10 * 60 * 1000)) return tooManyRequests(rateLimitRetryAfter(key));
  const snap = await adminDb.collection('users').doc(auth.decoded.uid).get();
  const pii = readPii(snap.data());
  // cpfLocked: o checkout e o perfil mostram o CPF só para leitura.
  const cpfLocked = !!pii.cpf && await hasEverPaidOrder(auth.decoded.uid);
  return NextResponse.json({ ...pii, cpfLocked }, { headers: { 'Cache-Control': 'private, no-store' } });
}

const schema = z.object({
  cpf: z.string().max(20).optional(),
  phone: z.string().max(30).optional(),
}).strict();

export async function PUT(req: NextRequest) {
  const auth = await verifyAuth(req, { allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;
  // Nem trocar: com a senha vazada, dava para pôr o próprio telefone na conta
  // de outra pessoa (e receber o que a loja manda sobre os pedidos dela).
  const untrusted = await requireTrustedLogin(adminDb, auth.decoded);
  if (untrusted) return untrusted;
  if (!await rateLimit(`user-pii:${auth.decoded.uid}`, 30, 10 * 60 * 1000)) return tooManyRequests(rateLimitRetryAfter(`user-pii:${auth.decoded.uid}`), 'Muitas alterações. Aguarde alguns minutos.');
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

  const ref = adminDb.collection('users').doc(auth.decoded.uid);
  if (values.cpf !== undefined) {
    // Depois da primeira compra paga o CPF não muda (nem some): ver
    // lib/orders/cpfLock.ts. Primeiro CPF e o mesmo CPF de novo passam.
    const current = readPii((await ref.get()).data()).cpf.replace(/\D/g, '');
    if (current && current !== values.cpf && await hasEverPaidOrder(auth.decoded.uid)) {
      return NextResponse.json({ error: CPF_LOCKED_MESSAGE, field: 'cpf', code: 'CPF_LOCKED' }, { status: 409 });
    }
  }

  await ref.set(piiPatch(values), { merge: true });
  return NextResponse.json({ ok: true });
}
