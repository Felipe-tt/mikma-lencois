import 'server-only';

import { FieldValue } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { REFUND_CLAIM_MS } from '@/lib/orders/constants';
import { paidOutside } from '@/lib/orders/internalCosts';
import { timelineOnOrder } from '@/lib/orders/writeTimeline';

import { orderDoc } from './repository.server';

// Reembolso do pedido: trava, liberação e registro (inteiro ou de cobrança duplicada).

// ---------------------------------------------------------------------------
// refund

export type RefundClaim =
  | { error: string; status: number }
  | { kind: 'checkout' | 'transparent'; chargeId: string; sandbox: boolean; totalCents: number };

/**
 * Trava: marca "processing" na transação para dois cliques (ou duas abas)
 * não mandarem dois estornos.
 */
export function claimRefund(orderId: string): Promise<RefundClaim> {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: 'Pedido não encontrado', status: 404 } as const;
    const o = snap.data()!;
    const p = (o.payment ?? {}) as {
      method?: string;
      txId?: string;
      checkoutId?: string;
      paidAt?: unknown;
      lateCaptureTxId?: string;
      refundStatus?: string;
      confirmedManually?: boolean;
      confirmedManuallyBy?: string;
      abacateSandbox?: boolean;
      refundClaimAt?: number;
    };
    if (p.refundStatus === 'done') return { error: 'O estorno já foi feito.', status: 409 } as const;
    if (p.refundStatus === 'processing' && Date.now() - (p.refundClaimAt ?? 0) < REFUND_CLAIM_MS) {
      return { error: 'Já existe um estorno em andamento para este pedido.', status: 409 } as const;
    }
    const late = !!p.lateCaptureTxId && !p.paidAt;
    if (!late && !(o.status === 'cancelled' && p.paidAt)) {
      return { error: 'Só dá para estornar um pedido pago que foi cancelado.', status: 400 } as const;
    }
    if (!late && paidOutside(p)) {
      return {
        error: 'Este pedido foi pago por fora da AbacatePay. Devolva pelo mesmo meio e marque como feito.',
        status: 400,
      } as const;
    }
    // Cartão no próprio site (card_) e PIX são cobranças transparentes;
    // cartão pela página da AbacatePay é um checkout (bill_).
    const transparentCard = p.method === 'card' && !!p.txId?.startsWith('card_');
    const isCheckout = late ? p.lateCaptureTxId!.startsWith('bill_') : p.method === 'card' && !transparentCard;
    const kind = isCheckout ? ('checkout' as const) : ('transparent' as const);
    let chargeId = kind === 'transparent' ? p.txId : p.checkoutId;
    if (late) chargeId = p.lateCaptureTxId!;
    if (!chargeId) return { error: 'Cobrança da AbacatePay não encontrada neste pedido.', status: 400 } as const;
    tx.update(ref, { 'payment.refundStatus': 'processing', 'payment.refundClaimAt': Date.now() });
    return { kind, chargeId, sandbox: !!p.abacateSandbox, totalCents: o.totalCents as number };
  });
}

/** Estorno recusado: o pedido volta a "pendente" e solta a trava. */
export async function releaseRefundClaim(orderId: string) {
  await orderDoc(orderId).update({ 'payment.refundStatus': 'pending', 'payment.refundClaimAt': FieldValue.delete() });
}

/**
 * Fecha o estorno feito. O webhook do estorno pode ter chegado antes e já
 * fechado o pedido (e avisado o cliente): devolve o pedido só para quem
 * fecha agora, que é quem manda o e-mail.
 */
export function closeRefund(orderId: string, uid: string, refundId: unknown, note: string) {
  const ref = orderDoc(orderId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const o = snap.data();
    const already = (o?.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done';
    tx.update(ref, {
      'payment.refundStatus': 'done',
      ...(already ? {} : { 'payment.refundedAt': FieldValue.serverTimestamp(), 'payment.refundedBy': uid }),
      'payment.refundId': refundId,
      'payment.refundClaimAt': FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, ref, {
        status: 'cancelled',
        at: new Date().toISOString(),
        note,
      }),
    });
    return already ? null : (o ?? null);
  });
}

// ---------------------------------------------------------------------------
// refund-duplicate

const duplicateClaimKey = (chargeId: string) => `payment.duplicateRefundClaims.${chargeId}`;

/** Trava por cobrança: dois cliques (ou duas abas) não mandam dois estornos. */
export function claimDuplicateRefund(
  orderId: string,
  chargeId: string,
): Promise<{ error: string; status: number } | { sandbox: boolean }> {
  const ref = orderDoc(orderId);
  const claimKey = duplicateClaimKey(chargeId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: 'Pedido não encontrado', status: 404 } as const;
    const p = (snap.data()!.payment ?? {}) as {
      duplicateTxIds?: string[];
      duplicateRefundedTxIds?: string[];
      duplicateRefundClaims?: Record<string, number>;
      abacateSandbox?: boolean;
    };
    if (!(p.duplicateTxIds ?? []).includes(chargeId)) {
      return { error: 'Essa cobrança não é uma cobrança em dobro deste pedido.', status: 400 } as const;
    }
    if ((p.duplicateRefundedTxIds ?? []).includes(chargeId)) {
      return { error: 'Essa cobrança já foi estornada.', status: 409 } as const;
    }
    if (Date.now() - (p.duplicateRefundClaims?.[chargeId] ?? 0) < REFUND_CLAIM_MS) {
      return { error: 'Já existe um estorno em andamento para essa cobrança.', status: 409 } as const;
    }
    tx.update(ref, { [claimKey]: Date.now() });
    return { sandbox: !!p.abacateSandbox };
  });
}

export async function releaseDuplicateRefundClaim(orderId: string, chargeId: string) {
  await orderDoc(orderId).update({ [duplicateClaimKey(chargeId)]: FieldValue.delete() });
}

/** Registra a cobrança em dobro estornada; devolve o pedido só para quem registrou agora. */
export function closeDuplicateRefund(orderId: string, chargeId: string, staff: string) {
  const ref = orderDoc(orderId);
  const claimKey = duplicateClaimKey(chargeId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const done = (
      (snap.data()?.payment as { duplicateRefundedTxIds?: string[] } | undefined)?.duplicateRefundedTxIds ?? []
    ).includes(chargeId);
    tx.update(ref, {
      [claimKey]: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
      // O aviso do estorno pode ter chegado antes e já registrado.
      ...(done
        ? {}
        : {
            'payment.duplicateRefundedTxIds': FieldValue.arrayUnion(chargeId),
            ...timelineOnOrder(tx, ref, {
              status: snap.data()?.status,
              at: new Date().toISOString(),
              note: `Cobrança em dobro estornada pela AbacatePay por ${staff} (id ${chargeId.slice(-8)}). O pedido continua pago.`,
            }),
          }),
    });
    return done ? null : (snap.data() ?? null);
  });
}

// ---------------------------------------------------------------------------
// mark-refunded

export async function markOrderRefunded(
  orderId: string,
  uid: string,
  staff: string,
  note: string | undefined,
): Promise<{ result: 'NOT_FOUND' | 'ALREADY' | 'NOTHING' | 'OK'; refunded: FirebaseFirestore.DocumentData | null }> {
  const ref = orderDoc(orderId);
  let refunded: FirebaseFirestore.DocumentData | null = null;
  const result = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'NOT_FOUND' as const;
    const order = snap.data()!;
    refunded = order;
    const payment = (order.payment ?? {}) as { paidAt?: unknown; lateCaptureTxId?: string; refundStatus?: string };
    if (payment.refundStatus === 'done') return 'ALREADY' as const;
    const owesRefund = order.status === 'cancelled' && !!payment.paidAt;
    if (!owesRefund && !payment.lateCaptureTxId) return 'NOTHING' as const;
    const at = new Date().toISOString();
    tx.update(ref, {
      'payment.refundStatus': 'done',
      'payment.refundedAt': FieldValue.serverTimestamp(),
      'payment.refundedBy': uid,
      updatedAt: FieldValue.serverTimestamp(),
      ...timelineOnOrder(tx, ref, {
        status: order.status,
        at,
        note: `Estorno feito, registrado por ${staff}${note ? ` · ${note}` : ''}`,
      }),
    });
    return 'OK' as const;
  });
  return { result, refunded };
}
