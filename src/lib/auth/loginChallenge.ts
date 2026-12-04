import { timingSafeEqual } from 'node:crypto';
import type { DocumentData, DocumentReference, Firestore } from 'firebase-admin/firestore';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { plural } from '@/lib/plural';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/security';
import { readJson } from '@/lib/body';

/**
 * "Não fui eu" vale por 1 dia: a pessoa pode ler o e-mail horas depois e
 * ainda precisa bloquear e trocar a senha. Confirmar o login vale 10 min.
 */
export const DENY_WINDOW_MS = 24 * 60 * 60 * 1000;

type LinkCheck =
  | { ok: true; ref: DocumentReference; data: DocumentData }
  | { ok: false; response: NextResponse };

const fail = (error: string): LinkCheck => ({ ok: false, response: NextResponse.json({ error }, { status: 400 }) });

/**
 * Confere o link do e-mail de confirmação de login (login_challenges/{email}).
 * Token errado só conta a tentativa: apagar o desafio deixava quem soubesse
 * o e-mail invalidar o link da dona da conta. O token é longo e aleatório,
 * e o limite por IP de quem chama segura a força bruta.
 */
export async function checkChallengeLink(
  db: Firestore, email: string, token: string, { validForMs }: { validForMs?: number } = {},
): Promise<LinkCheck> {
  const ref = db.collection('login_challenges').doc(email);
  const snap = await ref.get();
  if (!snap.exists) return fail('Link expirado. Faça login novamente.');
  const data = snap.data()!;
  const expected = Buffer.from(String(data.token ?? ''));
  const given = Buffer.from(token);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    await ref.update({ attempts: (data.attempts ?? 0) + 1 });
    return fail('Este link não vale mais. Se pediu outro login, use o e-mail mais recente.');
  }
  const deadline = validForMs === undefined ? Number(data.expiresAt) : Date.parse(String(data.createdAt)) + validForMs;
  if (!(Date.now() <= deadline)) return fail('Link expirado. Faça login novamente.');
  return { ok: true, ref, data };
}

const linkSchema = z.object({
  email: z.string().email().max(256).toLowerCase(),
  token: z.string().min(20).max(100),
});

/**
 * Lê o pedido do "Sim, fui eu" ou do "Não fui eu": limite por IP (10 a
 * cada 15 min por ação), corpo { email, token } e o link conferido.
 */
export async function readChallengeLinkRequest(
  db: Firestore, req: NextRequest, action: 'confirm' | 'deny', opts: { validForMs?: number } = {},
): Promise<{ ok: true; ref: DocumentReference; data: DocumentData; email: string; ip: string } | { ok: false; response: NextResponse }> {
  const ip = getClientIp(req);
  const ipKey = `login-${action}:${ip}`;
  if (!await rateLimit(ipKey, 10, 15 * 60 * 1000)) {
    const wait = Math.ceil(rateLimitRetryAfter(ipKey) / 60000);
    return { ok: false, response: tooManyRequests(rateLimitRetryAfter(ipKey), `Muitas tentativas. Aguarde ${plural(wait, 'minuto', 'minutos')}.`) };
  }

  let body: unknown;
  try { body = await readJson(req); } catch { return { ok: false, response: NextResponse.json({ error: 'Dados inválidos' }, { status: 400 }) }; }
  const parsed = linkSchema.safeParse(body);
  if (!parsed.success) return { ok: false, response: NextResponse.json({ error: 'Link inválido' }, { status: 400 }) };

  const { email, token } = parsed.data;
  const link = await checkChallengeLink(db, email, token, opts);
  return link.ok ? { ...link, email, ip } : link;
}
