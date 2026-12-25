// Reembolso que a Uber registra na corrida: leitura e gravação no pedido.
import 'server-only';

import { adminDb } from '@/lib/firebase/admin';
import { withInternalCosts, costsRef } from '@/lib/orders/internalCosts';
import type { InternalCosts } from '@/lib/orders/types';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

import { text } from './uberStatusMaps';

type DocRef = FirebaseFirestore.DocumentReference;

const cents = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/** Reembolso que a Uber registrou na corrida (event.refund_request), já resumido. */
interface UberRefund {
  id: string;
  at: string;
  currency?: string;
  /** O que a Uber devolve para a loja (frete e itens), em centavos. */
  uberCents: number;
  /** O que fica por conta da loja devolver ao cliente, em centavos. */
  partnerCents: number;
  reasons: Array<{ reason: string; faultOf?: string; items: string[] }>;
}

export function parseUberRefund(data: Record<string, unknown> | undefined): UberRefund | null {
  const id = typeof data?.id === 'string' ? data.id.slice(0, 80) : '';
  if (!id) return null;
  const rows = Array.isArray(data?.refund_order_items)
    ? (data.refund_order_items as Array<Record<string, unknown>>)
    : [];
  return {
    id,
    at: typeof data?.created_at === 'string' ? data.created_at.slice(0, 40) : new Date().toISOString(),
    ...(typeof data?.currency_code === 'string' ? { currency: data.currency_code.slice(0, 3) } : {}),
    uberCents: cents(data?.total_uber_refund),
    partnerCents: cents(data?.total_partner_refund),
    reasons: rows.slice(0, 20).map(r => ({
      reason: text(r?.reason, 60) ?? 'desconhecido',
      ...(text(r?.party_at_fault, 30) ? { faultOf: text(r?.party_at_fault, 30) } : {}),
      items: (Array.isArray(r?.refund_items) ? (r.refund_items as Array<{ name?: unknown; quantity?: unknown }>) : [])
        .slice(0, 20)
        .map(i => `${cents(i?.quantity) || 1}x ${text(i?.name, 80) ?? 'item'}`),
    })),
  };
}

/**
 * Guarda no pedido o reembolso que a Uber registrou (item danificado,
 * extraviado...) e avisa a equipe, uma vez por reembolso. Devolve true se
 * era novo.
 */
export async function recordUberRefund(orderRef: DocRef, data: Record<string, unknown> | undefined): Promise<boolean> {
  const refund = parseUberRefund(data);
  if (!refund) return false;
  const costsDocRef = costsRef(orderRef);
  const fresh = await adminDb.runTransaction(async tx => {
    const [orderSnap, costsSnap] = await Promise.all([tx.get(orderRef), tx.get(costsDocRef)]);
    const order = orderSnap.data();
    if (!order) return false;
    const saved = costsSnap.data() as InternalCosts | undefined;
    // Pedido antigo pode ter reembolsos no próprio pedido: confere os dois.
    if (
      (withInternalCosts(order.delivery as Order['delivery'] | undefined, saved).uberRefunds ?? []).some(
        r => r.id === refund.id,
      )
    ) {
      return false;
    }
    tx.set(costsDocRef, { uberRefunds: [...(saved?.uberRefunds ?? []), refund].slice(-10) }, { merge: true });
    return true;
  });
  if (!fresh) return false;

  const why = refund.reasons.map(r => r.reason).join(', ') || 'sem motivo informado';
  const title = 'Reembolso registrado pela Uber ⚠️';
  const body =
    `Pedido ${orderRef.id.slice(0, 8)}: ${why}. Uber devolve ${formatCurrency(refund.uberCents)}` +
    (refund.partnerCents ? `, loja devolve ${formatCurrency(refund.partnerCents)} ao cliente.` : '.');
  await notifySeller({
    title,
    body,
    url: `/painel/pedidos/${orderRef.id}`,
    data: { orderId: orderRef.id, event: 'uber_refund' },
  });
  await notifyInApp({
    type: 'uber_problem',
    message: `${title}: ${body}`,
    orderId: orderRef.id,
    url: `/painel/pedidos/${orderRef.id}`,
  });
  return true;
}
