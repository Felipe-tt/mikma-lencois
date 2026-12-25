import { randomBytes } from 'node:crypto';

import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { SHARE_DAYS } from '@/lib/cart/constants';
import { adminDb } from '@/lib/firebase/admin';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests } from '@/lib/platform/security';

type Tx = Parameters<Parameters<typeof adminDb.runTransaction>[0]>[0];

/**
 * sharedCarts/{token} deste dono, ou null. O token vem de carts/{uid}, que o
 * próprio cliente grava pelo navegador (regra isSelf): sem esta conferência,
 * quem pusesse ali o token do link de outra pessoa renovava esse link
 * apontando para o próprio carrinho, ou apagava o link dela.
 */
async function linkDoDono(tx: Tx, token: unknown, uid: string) {
  if (typeof token !== 'string' || !token || token.includes('/')) return null;
  const ref = adminDb.collection('sharedCarts').doc(token);
  return (await tx.get(ref)).data()?.uid === uid ? ref : null;
}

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
  const cartRef = adminDb.collection('carts').doc(uid);
  // Primeiro nome, pra quem abre o link ver "Carrinho da Ana".
  const fullName = String((await adminDb.collection('users').doc(uid).get()).data()?.name ?? auth.decoded.name ?? '');
  const ownerName = fullName.trim().split(/\s+/)[0]?.slice(0, 24) ?? '';
  await adminDb.runTransaction(async tx => {
    const old = await linkDoDono(tx, (await tx.get(cartRef)).data()?.share?.token, uid);
    if (old) tx.delete(old);
    tx.set(adminDb.collection('sharedCarts').doc(token), { uid, expiresAt });
    // set com merge mescla mapas: o share antigo sai antes.
    tx.set(cartRef, { userId: uid, share: FieldValue.delete() }, { merge: true });
    tx.set(cartRef, { share: { token, expiresAt, ownerName, log: [], addedBy: {}, viewers: {} } }, { merge: true });
  });
  return NextResponse.json({ token, expiresAt: expiresAt.toMillis() });
}

/** PATCH: renova o link por mais SHARE_DAYS dias, sem trocar o endereço. */
export async function PATCH(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  const cartRef = adminDb.collection('carts').doc(auth.decoded.uid);
  const expiresAt = Timestamp.fromMillis(Date.now() + SHARE_DAYS * 86_400_000);
  const ok = await adminDb.runTransaction(async tx => {
    const share = (await tx.get(cartRef)).data()?.share;
    if (!share?.token || share.paidAt) return false;
    const link = await linkDoDono(tx, share.token, auth.decoded.uid);
    if (!link) return false;
    tx.set(link, { uid: auth.decoded.uid, expiresAt });
    tx.update(cartRef, { 'share.expiresAt': expiresAt });
    return true;
  });
  if (!ok) return NextResponse.json({ error: 'Nenhum link ligado.' }, { status: 404 });
  return NextResponse.json({ expiresAt: expiresAt.toMillis() });
}

/** PUT: o dono está com o carrinho aberto (aparece como online pra quem tem o link). */
export async function PUT(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  if (!(await rateLimit(`cart-share-ping:${auth.decoded.uid}`, 6, 60_000))) return NextResponse.json({ ok: true });
  const cartRef = adminDb.collection('carts').doc(auth.decoded.uid);
  const share = (await cartRef.get()).data()?.share;
  if (!share?.token) return NextResponse.json({ ok: false });
  await cartRef.update({ 'share.viewers.owner': { name: share.ownerName || 'Dono', at: Date.now(), owner: true } });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const auth = await verifyAuth(req);
  if (!auth.ok) return auth.response;
  const cartRef = adminDb.collection('carts').doc(auth.decoded.uid);
  await adminDb.runTransaction(async tx => {
    const old = await linkDoDono(tx, (await tx.get(cartRef)).data()?.share?.token, auth.decoded.uid);
    if (old) tx.delete(old);
    tx.set(cartRef, { share: FieldValue.delete() }, { merge: true });
  });
  return NextResponse.json({ ok: true });
}
