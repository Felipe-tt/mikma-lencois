import { NextRequest, NextResponse } from 'next/server';
import type { UserRecord } from 'firebase-admin/auth';
import { z } from 'zod';
import { adminAuth } from '@/lib/firebase/admin';
import { verifyAuth, getClientIp, tooManyRequests } from '@/lib/security';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';

// O Admin SDK não busca por texto. E-mail completo vai direto na conta
// (vale para qualquer tamanho de loja); parte do e-mail ou do nome percorre
// as contas em páginas de 1000, até 5000, e filtra em memória. Convidados
// (contas anônimas, uma por visitante que comprou sem cadastro) ficam de
// fora: antes eles ocupavam a única página lida e escondiam os clientes.
// Nunca expõe nada além de uid/e-mail/nome/foto/role.
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const MAX_RESULTS = 20;

const isEmail = (q: string) => z.string().email().safeParse(q).success;

function toResult(u: UserRecord) {
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    photoURL: u.photoURL ?? null,
    role: ((u.customClaims as { role?: string } | undefined)?.role) ?? 'buyer',
  };
}

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['admin'] });
  if (!auth.ok) return auth.response;

  const ip = getClientIp(req);
  const key = `team-search:${auth.decoded.uid}`;
  if (!await rateLimit(key, 30, 60_000) || !await rateLimit(`team-search-ip:${ip}`, 60, 60_000)) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas buscas. Aguarde um pouco.');
  }

  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase();

  if (isEmail(q)) {
    const user = await adminAuth.getUserByEmail(q).catch(() => null);
    const users = user && !user.disabled ? [toResult(user)] : [];
    return NextResponse.json({ users, scanned: user ? 1 : 0, truncated: false });
  }

  const found: UserRecord[] = [];
  let scanned = 0;
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES && found.length < MAX_RESULTS; page++) {
    const res = await adminAuth.listUsers(PAGE_SIZE, pageToken);
    scanned += res.users.length;
    for (const u of res.users) {
      if (u.disabled || u.providerData.length === 0) continue; // anônima ou desativada
      const email = (u.email ?? '').toLowerCase();
      const name = (u.displayName ?? '').toLowerCase();
      if (!q || email.includes(q) || name.includes(q)) found.push(u);
      if (found.length >= MAX_RESULTS) break;
    }
    pageToken = res.pageToken;
    if (!pageToken) break;
  }

  return NextResponse.json({ users: found.map(toResult), scanned, truncated: !!pageToken && found.length < MAX_RESULTS });
}
