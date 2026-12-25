import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { confirmOrderPaid, InsufficientStockError } from '@/lib/orders/confirmPayment';
import { readJson } from '@/lib/platform/body';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';

const bodySchema = z.object({
  // Como o cliente pagou de fato: obrigatório, fica registrado no pedido e
  // no timeline pra auditoria (ex: "Dinheiro na retirada", "Transferência
  // direto pro vendedor", "Pago fiado, combinado por WhatsApp").
  note: z.string().trim().min(3).max(300),
  // PIX expirado sem estoque livre: o vendedor já viu o aviso e confirmou
  // que quer seguir mesmo deixando o estoque negativo.
  force: z.boolean().optional(),
});

/**
 * POST /api/orders/[orderId]/mark-paid-manually
 *
 * Confirma manualmente que um pedido foi pago por fora da AbacatePay:
 * dinheiro na entrega/retirada, transferência direta, outra plataforma,
 * combinado por WhatsApp, etc. Só seller/admin, e só em pedidos ainda
 * 'pending_payment' ou com o PIX expirado (pago por fora depois de vencer)
 * — nunca sobrescreve um pedido que já foi confirmado
 * (nem por webhook real, nem por outra confirmação manual).
 *
 * Passa pelo MESMO caminho de código do webhook real (confirmOrderPaid):
 * debita estoque, libera reserva, limpa carrinho, notifica vendedor e
 * envia o e-mail de confirmação pro cliente — a única diferença é a
 * origem da confirmação, marcada em payment.confirmedManually (quem e a
 * observação ficam em interno/custos, que o cliente não lê) para não se
 * confundir nunca com um pagamento real passado pela AbacatePay.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const uid = staff.uid;

  const limited = await limitPerMinute(req, 'mark-paid-manually', uid, 20);
  if (limited) return limited;

  const parsedBody = bodySchema.safeParse(await readJson(req).catch(() => ({})));
  if (!parsedBody.success) {
    return NextResponse.json({ error: 'Descreva como o pagamento foi feito (mínimo 3 caracteres).' }, { status: 400 });
  }
  const { note, force } = parsedBody.data;

  const snap = await adminDb.collection('orders').doc(orderId).get();
  if (!snap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const order = snap.data()!;

  if (order.status !== 'pending_payment' && order.status !== 'payment_expired') {
    return NextResponse.json({ error: 'Pedido não está mais aguardando pagamento.' }, { status: 400 });
  }

  let confirmed: boolean;
  try {
    confirmed = await confirmOrderPaid(orderId, `manual:${uid}:${Date.now()}`, `Pago manualmente por fora · ${note}`, {
      uid,
      note,
      force,
    });
  } catch (err) {
    if (err instanceof InsufficientStockError) {
      return NextResponse.json(
        { error: 'Sem estoque livre para este pedido.', code: 'INSUFFICIENT_STOCK', skus: err.skus },
        { status: 409 },
      );
    }
    throw err;
  }

  if (!confirmed) {
    return NextResponse.json(
      { error: 'Não foi possível confirmar, o pedido pode já ter sido pago ou cancelado. Atualize a página.' },
      { status: 409 },
    );
  }

  return NextResponse.json({ ok: true });
}
