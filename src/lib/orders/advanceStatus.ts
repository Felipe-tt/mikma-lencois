import { FieldValue } from 'firebase-admin/firestore';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { storeIdentity } from '@/lib/content/legal';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildPreparing, buildShipped, buildDelivered } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { withInternalCosts, costsRef } from '@/lib/orders/custosInternos';
import { timelineOnOrder } from '@/lib/orders/gravarTimeline';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import type { InternalCosts } from '@/lib/orders/types';
import { getSettings } from '@/lib/settings/settings';
import { isManualDispatch } from '@/lib/shipping/carriers';
import { recordShippingSpent } from '@/lib/shipping/shippingLedger';
import type { Order, OrderStatus, User } from '@/types';

/**
 * Avança o pedido uma etapa (pago, separando, enviado, entregue) e manda o
 * e-mail ao cliente. Usado pelo painel (update-status) e pelo rastreio
 * automático dos Correios (cron correios-rastreio).
 */
const ALLOWED: Partial<Record<OrderStatus, OrderStatus>> = {
  paid: 'preparing',
  preparing: 'shipped',
  shipped: 'delivered',
};

export class StatusError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function advanceOrderStatus(
  orderId: string,
  opts: { fromStatus?: string; trackingCode?: string; note?: string } = {},
): Promise<{ order: Order; next: OrderStatus; emailError: string | null }> {
  const ref = adminDb.collection('orders').doc(orderId);
  const costsDocRef = costsRef(ref);
  const now = new Date().toISOString();

  // Leitura e escrita na mesma transação: antes eram separadas, e dois
  // toques seguidos faziam o pedido pular de "pago" direto pra "enviado"
  // (sem rastreio) com dois e-mails pro cliente.
  const nfeProduction = (await getSettings()).nfeEnvironment === 'producao';
  const { order, next, realPriceCents } = await adminDb.runTransaction(
    async (tx): Promise<{ order: Order; next: OrderStatus; realPriceCents: number }> => {
      const [snap, costsSnap] = await Promise.all([tx.get(ref), tx.get(costsDocRef)]);
      if (!snap.exists) throw new StatusError(404, 'Pedido não encontrado');
      const current = { id: snap.id, ...snap.data() } as Order;
      // Custo do frete: no documento de custos; em pedido antigo, no próprio pedido.
      const cost =
        withInternalCosts(current.delivery, costsSnap.data() as InternalCosts | undefined).realPriceCents ?? 0;
      if (opts.fromStatus && opts.fromStatus !== current.status) {
        throw new StatusError(409, 'Este pedido já foi atualizado. Atualize a página.');
      }
      const target = ALLOWED[current.status];
      if (!target) {
        throw new StatusError(400, 'Este pedido não tem próximo passo. Atualize a página para ver em que pé ele está.');
      }
      if (target === 'shipped') {
        const blocked = shippingBlockReason(current, { nfeProducao: nfeProduction });
        if (blocked) throw new StatusError(409, blocked);
      }

      const update: Record<string, unknown> = {
        status: target,
        updatedAt: FieldValue.serverTimestamp(),
        ...timelineOnOrder(tx, ref, { status: target, at: now, ...(opts.note ? { note: opts.note } : {}) }),
      };
      if (target === 'shipped') {
        if (opts.trackingCode) update['delivery.trackingCode'] = opts.trackingCode;
        update['delivery.dispatchedAt'] = FieldValue.serverTimestamp();
        // Custo do frete deste pedido, para o caixa de frete poder ser refeito
        // a partir dos pedidos (ver recomputeShippingLedger).
        if (isManualDispatch(current.delivery?.carrier ?? '') && cost > 0) {
          tx.set(costsDocRef, { shippingCostCents: cost }, { merge: true });
        }
      }
      if (target === 'delivered') {
        update['delivery.deliveredAt'] = FieldValue.serverTimestamp();
      }
      tx.update(ref, update);
      return { order: current, next: target, realPriceCents: cost };
    },
  );

  // Despacho manual (Correios/Jadlog): registra no caixa de frete o valor
  // cotado como custo estimado. Antes isso vinha da compra da etiqueta no
  // Melhor Envio; sem registrar, o teto de prejuízo do frete grátis
  // (freeShippingMaxLossCents) nunca disparava. Best-effort.
  if (next === 'shipped') {
    const carrier = order.delivery?.carrier ?? '';
    if (isManualDispatch(carrier) && realPriceCents > 0) {
      try {
        await recordShippingSpent(realPriceCents);
      } catch (err) {
        console.warn('[shipping-ledger] falha ao registrar gasto do pedido %s:', orderId, err);
      }
    }
  }

  // Email ao cliente
  let emailError: string | null = null;
  try {
    const uSnap = await adminDb.collection('users').doc(order.userId).get();
    const userData = uSnap.data() as User | undefined;
    const customerEmail = userData?.email;
    const firstName = (userData?.name ?? '').split(' ')[0] || 'cliente';

    if (customerEmail) {
      const updatedOrder: Order = {
        ...order,
        status: next,
        delivery: {
          ...order.delivery,
          ...(next === 'shipped' && opts.trackingCode ? { trackingCode: opts.trackingCode } : {}),
        },
      };

      // Retirada na loja: o e-mail de separação diz onde buscar.
      const pickup =
        next === 'preparing' &&
        (order.delivery?.carrier ??
          (order as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier) === 'pickup'
          ? { address: storeIdentity(await getSettings()).address }
          : undefined;
      // Convidado: o botão já abre o pedido, sem senha (lib/auth/guestAccess.ts).
      const link = guestOrderLink(order.id, order.userId, userData, GUEST_EMAIL_LINK_TTL_MS);
      const payload =
        next === 'preparing'
          ? buildPreparing(updatedOrder, firstName, pickup, link)
          : next === 'shipped'
            ? buildShipped(updatedOrder, firstName, new Date(), link)
            : next === 'delivered'
              ? buildDelivered(updatedOrder, firstName, link)
              : null;

      if (payload) {
        await sendEmail({
          to: customerEmail,
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
          from: 'noreply',
          replyTo: CONTACT_EMAIL,
        });
      }
    }
  } catch (err) {
    emailError = err instanceof Error ? err.message : String(err);
    console.error('[update-status] email error:', emailError);
  }

  return { order, next, emailError };
}
