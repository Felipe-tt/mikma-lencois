import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isGuestToken } from '@/lib/auth/guestAccess';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { ORDER_CPF_FIELD, moveCouponUsage } from '@/lib/orders/couponUsage';
import { cpfDeOutraConta, moverDonaDoCpf } from '@/lib/orders/cpfDono';
import { cpfBlindIndex, piiPatch, readPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import {
  MAX_CART_ITEM_QUANTITY,
  MAX_CART_LINES,
  getClientIp,
  tooManyRequests,
  validateBody,
} from '@/lib/platform/security';
import { isValidCpf } from '@/lib/shared/masks';
import type { CartItem } from '@/types';

const schema = z.object({ guestToken: z.string().min(20).max(4096) });

// Convidado ("comprar sem cadastro") entrou numa conta: passa o carrinho e
// os pedidos dele para a conta. A posse do convidado é provada pelo token
// dele (guardado no navegador antes do login), não por um uid solto.
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const key = `merge-guest:ip:${ip}`;
  if (!(await rateLimit(key, 10, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(key));

  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  const body = await validateBody(req, schema);
  if (!body.ok) return body.response;

  let account, guest;
  try {
    account = await adminAuth.verifyIdToken(authHeader.slice(7), true);
    guest = await adminAuth.verifyIdToken(body.data.guestToken, true);
  } catch {
    return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
  }
  if (!isGuestToken(guest) || isGuestToken(account)) {
    return NextResponse.json({ error: 'Nada a juntar' }, { status: 400 });
  }
  if (guest.uid === account.uid) return NextResponse.json({ ok: true, merged: 0 });

  // Carrinho: passa sempre (o token do convidado prova que é o mesmo
  // navegador). Quem põe produto no carrinho sem login vira convidado na
  // hora, ainda sem e-mail, e o carrinho sumia quando a pessoa entrava na
  // conta. Soma os itens aos da conta (mesmo SKU e mesma observação viram
  // uma linha só).
  const guestCartRef = adminDb.collection('carts').doc(guest.uid);
  const accountCartRef = adminDb.collection('carts').doc(account.uid);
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
    // A soma não passa do estoque livre (nem do teto do carrinho, senão o
    // checkout recusava o carrinho inteiro como inválido). Se o estoque já
    // não cobre nem uma das duas linhas, fica a maior: o carrinho avisa.
    const skus = [
      ...new Set(
        [...summed.keys()].map(line => line.sku).filter(sku => typeof sku === 'string' && sku && !sku.includes('/')),
      ),
    ];
    const invSnaps = await Promise.all(skus.map(sku => tx.get(adminDb.collection('inventory').doc(sku))));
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
      { userId: account.uid, items: items.slice(0, MAX_CART_LINES), updatedAt: new Date().toISOString() },
      { merge: true },
    );
    tx.delete(guestCartRef);
  });

  // Pedidos, trocas e avaliações só com o mesmo e-mail da conta (e a conta
  // com o e-mail confirmado). Num computador compartilhado, quem entra
  // depois numa conta própria não herda as compras do convidado.
  const guestProfile = (await adminDb.collection('users').doc(guest.uid).get()).data();
  const guestEmail = guestProfile?.email;
  const accountEmail = account.email?.toLowerCase();
  if (
    !account.email_verified ||
    !accountEmail ||
    typeof guestEmail !== 'string' ||
    guestEmail.toLowerCase() !== accountEmail
  ) {
    // Convidado sem pedido: o carrinho já passou, não sobra nada dele.
    const anyOrder = await adminDb.collection('orders').where('userId', '==', guest.uid).limit(1).get();
    if (anyOrder.empty) {
      await adminDb.collection('users').doc(guest.uid).delete();
      await adminAuth.deleteUser(guest.uid).catch(() => {});
    }
    return NextResponse.json({ ok: true, merged: 0, skipped: 'email' });
  }

  // Pedidos feitos como convidado passam a aparecer na conta, com as trocas
  // e avaliações deles (antes ficavam no convidado: o cliente não via o
  // andamento da troca na conta).
  const [orders, returns, reviews] = await Promise.all([
    adminDb.collection('orders').where('userId', '==', guest.uid).limit(50).get(),
    adminDb.collection('returns').where('userId', '==', guest.uid).limit(50).get(),
    adminDb.collection('reviews').where('userId', '==', guest.uid).limit(50).get(),
  ]);
  // O perfil do convidado (com o CPF dele) é apagado: o CPF vai em HMAC
  // para os pedidos, senão a compra some da checagem de primeira compra
  // por CPF (a conta pode ter outro CPF ou nenhum).
  const guestCpfHash = guestCpfIndex(guestProfile);
  const batch = adminDb.batch();
  orders.docs.forEach(d =>
    batch.update(d.ref, {
      userId: account.uid,
      mergedFromGuest: guest.uid,
      ...(guestCpfHash ? { [ORDER_CPF_FIELD]: guestCpfHash } : {}),
    }),
  );
  returns.docs.forEach(d => batch.update(d.ref, { userId: account.uid }));
  reviews.docs.forEach(d => batch.update(d.ref, { userId: account.uid }));
  batch.delete(adminDb.collection('users').doc(guest.uid));
  await batch.commit();
  // Usos de cupom do convidado contam para a conta (limite por cliente).
  const codes = new Set(
    orders.docs.map(d => d.get('couponCode')).filter((c): c is string => typeof c === 'string' && c.length > 0),
  );
  for (const code of codes) await moveCouponUsage(code, guest.uid, account.uid);
  // O convidado era o dono do CPF (lib/orders/cpfDono.ts): passa para a conta.
  if (guestCpfHash) await moverDonaDoCpf(guestCpfHash, guest.uid, account.uid);
  // Conta sem CPF: fica com o do convidado (o mesmo dos pedidos que acabaram
  // de passar). Sem isso a conta tinha compra paga e nenhum CPF, e o primeiro
  // CPF gravado depois podia ser qualquer um, furando a trava do CPF
  // (lib/orders/cpfLock.ts). Conta que já tem CPF fica com o dela.
  await adoptGuestCpf(account.uid, guestProfile).catch(err =>
    console.error('[merge-guest] CPF do convidado não passou (ignorado):', err),
  );
  await adminAuth.deleteUser(guest.uid).catch(() => {});

  return NextResponse.json({ ok: true, merged: orders.size });
}

/** HMAC do CPF do perfil do convidado, ou null sem CPF ou sem chave de PII. */
function guestCpfIndex(profile: Record<string, unknown> | undefined): string | null {
  if (!profile || !process.env.PII_ENCRYPTION_KEY) return null;
  if (typeof profile.cpfHash === 'string' && profile.cpfHash) return profile.cpfHash;
  try {
    const cpf = readPii(profile).cpf.replace(/\D/g, '');
    return cpf.length === 11 ? cpfBlindIndex(cpf) : null;
  } catch {
    return null;
  }
}

/**
 * Grava o CPF do convidado na conta (criptografado, com o cpfHash) só se a
 * conta ainda não tem CPF: é o mesmo caso do primeiro CPF no PUT
 * /api/user/pii, que a trava deixa passar. Relê a conta numa transação para
 * não sobrescrever um CPF gravado nesse meio tempo.
 */
async function adoptGuestCpf(accountUid: string, guestProfile: Record<string, unknown> | undefined): Promise<void> {
  if (!guestProfile || !process.env.PII_ENCRYPTION_KEY) return;
  const cpf = readPii(guestProfile).cpf.replace(/\D/g, '');
  if (!isValidCpf(cpf)) return;
  // CPF que já é de outra conta com compra paga não entra nesta.
  if (await cpfDeOutraConta(cpf, accountUid)) return;
  const ref = adminDb.collection('users').doc(accountUid);
  await adminDb.runTransaction(async tx => {
    const current = readPii((await tx.get(ref)).data()).cpf.replace(/\D/g, '');
    if (current) return;
    tx.set(ref, piiPatch({ cpf }), { merge: true });
  });
}
