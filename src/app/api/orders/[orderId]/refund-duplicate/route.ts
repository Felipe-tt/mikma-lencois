import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { notifyDuplicateRefunded } from '@/lib/email/cancelledEmail';
import { adminDb } from '@/lib/firebase/admin';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { refundCharge } from '@/lib/payments/abacatepayApi';
import { logErroPagamento } from '@/lib/payments/erroPagamento';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

const bodySchema = z.object({ chargeId: z.string().regex(/^[\w-]{1,100}$/) });

/**
 * POST /api/orders/[orderId]/refund-duplicate
 *
 * Estorna pela AbacatePay a cobrança que o cliente pagou a mais (pagou o
 * mesmo pedido duas vezes). Antes o painel só dizia, no histórico, para
 * estornar pelo site da AbacatePay. O pedido continua pago: sai só a
 * cobrança em dobro (o aviso do estorno no webhook também sabe disso).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'refund-duplicate', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const { chargeId } = parsed.data;
  const quem = await staffName(decoded);

  const ref = adminDb.collection('orders').doc(orderId);
  const claimKey = `payment.duplicateRefundClaims.${chargeId}`;
  // Trava por cobrança: dois cliques (ou duas abas) não mandam dois estornos.
  const claim = await adminDb.runTransaction(async tx => {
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
    if (Date.now() - (p.duplicateRefundClaims?.[chargeId] ?? 0) < 5 * 60_000) {
      return { error: 'Já existe um estorno em andamento para essa cobrança.', status: 409 } as const;
    }
    tx.update(ref, { [claimKey]: Date.now() });
    return { sandbox: !!p.abacateSandbox };
  });
  if ('error' in claim) return NextResponse.json({ error: claim.error }, { status: claim.status });

  // Cartão pela página da AbacatePay é checkout (bill_); PIX e cartão no site, transparente.
  const kind = chargeId.startsWith('bill_') ? 'checkout' : 'transparent';
  const reason = `Cobrança em dobro do pedido #${orderId.slice(-8).toUpperCase()}`;
  const result = await refundCharge(kind, chargeId, reason, claim.sandbox);
  if (!result.ok) {
    // Sem resposta: o estorno pode ter sido feito. A trava segura um novo
    // clique por 5 minutos e o aviso do estorno (webhook) fecha se tiver ido.
    if (result.status === 0) {
      return NextResponse.json(
        {
          error:
            'A AbacatePay não respondeu. O estorno pode ter sido feito: confira em alguns minutos antes de tentar de novo.',
        },
        { status: 504 },
      );
    }
    await ref.update({ [claimKey]: FieldValue.delete() });
    if (result.status === 401) {
      return NextResponse.json(
        {
          error:
            'A chave da AbacatePay não tem permissão de estorno. Ative a permissão de reembolso na chave ou estorne pelo painel da AbacatePay.',
        },
        { status: 502 },
      );
    }
    logErroPagamento('refund-duplicate', result.status, result.error);
    return NextResponse.json(
      { error: 'O estorno não foi aceito agora. Tente de novo daqui a pouco.' },
      { status: 502 },
    );
  }

  const closedHere = await adminDb.runTransaction(async tx => {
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
            ...timelineNoPedido(tx, ref, {
              status: snap.data()?.status,
              at: new Date().toISOString(),
              note: `Cobrança em dobro estornada pela AbacatePay por ${quem} (id ${chargeId.slice(-8)}). O pedido continua pago.`,
            }),
          }),
    });
    return done ? null : (snap.data() ?? null);
  });
  // Só quem registrou manda o e-mail (o aviso do estorno pode ter chegado antes).
  if (closedHere) await notifyDuplicateRefunded(orderId, closedHere, chargeId);
  return NextResponse.json({ ok: true });
}
