import { randomBytes } from 'node:crypto';

import { Timestamp } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getUserSnap } from '@/lib/auth/repository.server';
import { SHARE_DAYS } from '@/lib/cart/constants';
import {
  createSharedCartLink,
  deleteSharedCartLink,
  markSharedCartOwnerOnline,
  renewSharedCartLink,
} from '@/lib/cart/repository.server';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests } from '@/lib/platform/security';

/** POST: cria (ou troca) o link "Montar junto" do carrinho. DELETE: desliga. */
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  const uid = auth.decoded.uid;
  if (!(await rateLimit(`cart-share:${uid}`, 10, 60 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`cart-share:${uid}`), 'Muitos links criados. Tente mais tarde.');
  }
  const token = randomBytes(16).toString('base64url');
  const expiresAt = Timestamp.fromMillis(Date.now() + SHARE_DAYS * 86_400_000);
  // Primeiro nome, pra quem abre o link ver "Carrinho da Ana".
  const fullName = String((await getUserSnap(uid)).data()?.name ?? auth.decoded.name ?? '');
  const ownerName = fullName.trim().split(/\s+/)[0]?.slice(0, 24) ?? '';
  await createSharedCartLink({ uid, token, expiresAt, ownerName });

  return NextResponse.json({ token, expiresAt: expiresAt.toMillis() });
}

/** PATCH: renova o link por mais SHARE_DAYS dias, sem trocar o endereço. */
export async function PATCH(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  const expiresAt = Timestamp.fromMillis(Date.now() + SHARE_DAYS * 86_400_000);
  const ok = await renewSharedCartLink(auth.decoded.uid, expiresAt);

  if (!ok) return NextResponse.json({ error: 'Nenhum link ligado.' }, { status: 404 });
  return NextResponse.json({ expiresAt: expiresAt.toMillis() });
}

/** PUT: o dono está com o carrinho aberto (aparece como online pra quem tem o link). */
export async function PUT(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  if (!(await rateLimit(`cart-share-ping:${auth.decoded.uid}`, 6, 60_000))) return NextResponse.json({ ok: true });
  if (!(await markSharedCartOwnerOnline(auth.decoded.uid))) return NextResponse.json({ ok: false });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  await deleteSharedCartLink(auth.decoded.uid);
  return NextResponse.json({ ok: true });
}
