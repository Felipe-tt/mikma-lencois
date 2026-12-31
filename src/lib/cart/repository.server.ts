import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';
import type { z } from 'zod';

import { CHAT_MAX, LOG_MAX } from '@/lib/cart/constants';
import type { sharedCartChangeSchema } from '@/lib/cart/schema';
import { activeViewers, applySharedOp, withMember, type SharedOp } from '@/lib/cart/sharedCart';
import { adminDb } from '@/lib/firebase/admin';
import { COLLECTIONS } from '@/lib/platform/collections';
import { MAX_CART_ITEM_QUANTITY, MAX_CART_LINES } from '@/lib/platform/security';
import type { CartItem } from '@/types';

type SharedCartChange = z.infer<typeof sharedCartChangeSchema>['change'];

/** Carrinho guardado da conta: carts/{uid}. */
export const cartDoc = (uid: string) => adminDb.collection(COLLECTIONS.carts).doc(uid);

/**
 * Passa o carrinho do convidado para a conta, somando os itens (mesmo SKU
 * e mesma observação viram uma linha só). A soma não passa do estoque livre
 * (nem do teto do carrinho, senão o checkout recusava o carrinho inteiro
 * como inválido). Se o estoque já não cobre nem uma das duas linhas, fica a
 * maior: o carrinho avisa.
 */
export async function mergeGuestCart(guestUid: string, accountUid: string) {
  const guestCartRef = cartDoc(guestUid);
  const accountCartRef = cartDoc(accountUid);
  await adminDb.runTransaction(async tx => {
    const [g, a] = await Promise.all([tx.get(guestCartRef), tx.get(accountCartRef)]);
    const guestItems = (g.data()?.items ?? []) as CartItem[];
    if (guestItems.length === 0) return;
    const items = [...((a.data()?.items ?? []) as CartItem[])];
    const qty = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0);
    const summed = new Map<CartItem, { before: number; guest: number }>();
    for (const it of guestItems) {
      const same = items.find(
        x => x.sku === it.sku && (x.note ?? '') === (it.note ?? '') && (x.swapSku ?? '') === (it.swapSku ?? ''),
      );
      if (!same) {
        items.push(it);
        continue;
      }
      const s = summed.get(same) ?? { before: qty(same.quantity), guest: 0 };
      summed.set(same, { before: s.before, guest: s.guest + qty(it.quantity) });
    }
    const skus = [
      ...new Set(
        [...summed.keys()].map(line => line.sku).filter(sku => typeof sku === 'string' && sku && !sku.includes('/')),
      ),
    ];
    const invSnaps = await Promise.all(skus.map(sku => tx.get(adminDb.collection(COLLECTIONS.inventory).doc(sku))));
    const free = new Map(
      invSnaps.map((snap, i) => {
        const inv = snap.data();
        return [skus[i], inv ? Math.max(0, (inv.quantity ?? 0) - (inv.reserved ?? 0)) : 0] as const;
      }),
    );
    for (const [line, { before, guest }] of summed) {
      const sum = Math.min(before + guest, free.get(line.sku) ?? 0);
      line.quantity = Math.min(MAX_CART_ITEM_QUANTITY, Math.max(1, sum, before, guest));
    }
    tx.set(
      accountCartRef,
      {
        userId: accountUid,
        items: items.slice(0, MAX_CART_LINES),
        updatedAt: new Date().toISOString(),
        // Cupom posto antes de entrar vai junto (o carrinho confere se ainda
        // vale para a conta). O que a conta já tinha fica.
        ...(g.data()?.couponCode && !a.data()?.couponCode ? { couponCode: g.data()!.couponCode as string } : {}),
      },
      { merge: true },
    );
    tx.delete(guestCartRef);
  });
}

// ---------------------------------------------------------------------------
// "Montar junto": link do carrinho

const sharedCartDoc = (token: string) => adminDb.collection(COLLECTIONS.sharedCarts).doc(token);

export const getSharedCartLinkSnap = (token: string) => sharedCartDoc(token).get();

/**
 * Alteração feita por quem abriu o link, numa transação sobre o carrinho do
 * dono. `member`: sessão que entrou pelo link (op join).
 */
export function applySharedCartChange(params: {
  token: string;
  ownerUid: string;
  member: string | null;
  who: string;
  viewer: string | undefined;
  change: SharedCartChange;
}): Promise<{ ok: boolean } | { error: string }> {
  const { token, member, who, viewer, change } = params;
  const cartRef = cartDoc(params.ownerUid);
  return adminDb.runTransaction(async tx => {
    const cart = (await tx.get(cartRef)).data();
    if (cart?.share?.token !== token) return { error: 'Esse link expirou ou foi desligado.' };
    const share = cart.share;
    const now = Date.now();
    // Antes da trava de pago: quem abre depois ainda vê o "pedido feito".
    if (member) {
      tx.update(cartRef, { 'share.members': withMember(share.members, member, now) });
      return { ok: true };
    }
    if (share.paidAt) return { error: 'Esse pedido já foi finalizado.' };
    // Online: quem mandou sinal nos últimos minutos (os antigos saem).
    const viewers = activeViewers(share.viewers, viewer, who, now);
    // Primeira vez que alguém entra pelo link: só daí o dono vê o painel completo.
    const joined = share.joinedAt ? {} : { 'share.joinedAt': now };
    if (change.op === 'ping') {
      tx.update(cartRef, { 'share.viewers': viewers, ...joined });
      return { ok: true };
    }
    // Dono finalizando a compra: o total não pode mudar no meio do pagamento.
    if (change.op !== 'msg' && change.op !== 'like' && share.lockedUntil && share.lockedUntil > now) {
      return {
        error: `${share.ownerName || 'Quem compartilhou'} está finalizando a compra. O carrinho está travado.`,
      };
    }
    if (change.op === 'like') {
      const items = (cart.items ?? []) as CartItem[];
      if (!items.some(i => i.sku === change.sku)) return { error: 'Esse item já saiu do carrinho.' };
      const skus = new Set(items.map(i => i.sku));
      const likes = Object.fromEntries(
        Object.entries((share.likes ?? {}) as Record<string, string[]>).filter(([k]) => skus.has(k)),
      );
      const list = likes[change.sku] ?? [];
      likes[change.sku] = list.includes(who) ? list.filter(n => n !== who) : [...list, who].slice(-20);
      tx.update(cartRef, { 'share.likes': likes, 'share.viewers': viewers, ...joined });
      return { ok: true };
    }
    if (change.op === 'msg') {
      const msg = { by: who, text: change.text, at: now };
      tx.update(cartRef, {
        'share.chat': [...((share.chat ?? []) as unknown[]), msg].slice(-CHAT_MAX),
        'share.viewers': viewers,
        ...joined,
      });
      return { ok: true };
    }
    const r = await applySharedOp(adminDb, (cart.items ?? []) as CartItem[], change as SharedOp);
    if ('error' in r) return r;
    // Quem pôs cada produto (por SKU, que não muda ao trocar a fronha).
    const skus = new Set(r.items.map(i => i.sku));
    const addedBy = Object.fromEntries(
      Object.entries((share.addedBy ?? {}) as Record<string, string>).filter(([k]) => skus.has(k)),
    );
    if (change.op === 'add') {
      const sku = `${change.productId}_${change.variantId}`;
      if (!addedBy[sku]) addedBy[sku] = who;
    }
    const entry = { by: who, text: r.text, at: now };
    tx.update(cartRef, {
      items: r.items,
      updatedAt: new Date().toISOString(),
      'share.lastEdit': entry,
      'share.log': [...((share.log ?? []) as unknown[]), entry].slice(-LOG_MAX),
      'share.addedBy': addedBy,
      'share.viewers': viewers,
      ...joined,
    });
    return { ok: true };
  });
}

type Tx = FirebaseFirestore.Transaction;

/**
 * sharedCarts/{token} deste dono, ou null. O token vem de carts/{uid}, que o
 * próprio cliente grava pelo navegador (regra isSelf): sem esta conferência,
 * quem pusesse ali o token do link de outra pessoa renovava esse link
 * apontando para o próprio carrinho, ou apagava o link dela.
 */
async function ownerLink(tx: Tx, token: unknown, uid: string) {
  if (typeof token !== 'string' || !token || token.includes('/')) return null;
  const ref = sharedCartDoc(token);
  return (await tx.get(ref)).data()?.uid === uid ? ref : null;
}

/** Cria (ou troca) o link do carrinho: o link antigo do dono sai. */
export async function createSharedCartLink(params: {
  uid: string;
  token: string;
  expiresAt: FirebaseFirestore.Timestamp;
  ownerName: string;
}) {
  const { uid, token, expiresAt, ownerName } = params;
  const cartRef = cartDoc(uid);
  await adminDb.runTransaction(async tx => {
    const old = await ownerLink(tx, (await tx.get(cartRef)).data()?.share?.token, uid);
    if (old) tx.delete(old);
    tx.set(sharedCartDoc(token), { uid, expiresAt });
    // set com merge mescla mapas: o share antigo sai antes.
    tx.set(cartRef, { userId: uid, share: FieldValue.delete() }, { merge: true });
    tx.set(cartRef, { share: { token, expiresAt, ownerName, log: [], addedBy: {}, viewers: {} } }, { merge: true });
  });
}

/** Renova o link sem trocar o endereço. false sem link ligado (ou já pago). */
export function renewSharedCartLink(uid: string, expiresAt: FirebaseFirestore.Timestamp): Promise<boolean> {
  const cartRef = cartDoc(uid);
  return adminDb.runTransaction(async tx => {
    const share = (await tx.get(cartRef)).data()?.share;
    if (!share?.token || share.paidAt) return false;
    const link = await ownerLink(tx, share.token, uid);
    if (!link) return false;
    tx.set(link, { uid, expiresAt });
    tx.update(cartRef, { 'share.expiresAt': expiresAt });
    return true;
  });
}

/** Dono com o carrinho aberto: aparece como online. false sem link ligado. */
export async function markSharedCartOwnerOnline(uid: string): Promise<boolean> {
  const cartRef = cartDoc(uid);
  const share = (await cartRef.get()).data()?.share;
  if (!share?.token) return false;
  await cartRef.update({ 'share.viewers.owner': { name: share.ownerName || 'Dono', at: Date.now(), owner: true } });
  return true;
}

/** Desliga o link do carrinho. */
export async function deleteSharedCartLink(uid: string) {
  const cartRef = cartDoc(uid);
  await adminDb.runTransaction(async tx => {
    const old = await ownerLink(tx, (await tx.get(cartRef)).data()?.share?.token, uid);
    if (old) tx.delete(old);
    tx.set(cartRef, { share: FieldValue.delete() }, { merge: true });
  });
}
