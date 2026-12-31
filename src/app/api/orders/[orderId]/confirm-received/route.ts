import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { sendOrderEmail } from '@/lib/orders/orderEmail.server';
import { ConfirmReceivedError, confirmOrderReceived } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireTrustedUser, limitPerMinute } from '@/lib/platform/security';
import { addSellerNotification } from '@/lib/push/repository.server';
import type { Order } from '@/types';

/**
 * POST /api/orders/[orderId]/confirm-received
 *
 * Deixa o PRÓPRIO CLIENTE confirmar que recebeu o pedido, sem depender do
 * vendedor marcar manualmente nem de um webhook da transportadora (Correios
 * e Melhor Envio não avisam status pra gente automaticamente — só a Uber
 * Direct faz isso, e mesmo assim é bom ter esse botão como reforço).
 *
 * Só o próprio cliente (order.userId === uid), só quando status === 'shipped'
 * (já foi despachado, ainda não foi marcado como entregue por ninguém), e
 * nunca pra retirada na loja (o vendedor confirma no balcão, o cliente não
 * está "recebendo" remotamente).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  const limited = await limitPerMinute(req, 'confirm-received', uid, 10);
  if (limited) return limited;

  // Leitura e escrita na mesma transação: concorrendo com o painel ou com
  // o webhook da Uber, o pedido virava "entregue" duas vezes e o cliente
  // recebia dois e-mails.
  let order: Order;
  try {
    order = await confirmOrderReceived(orderId, uid);
  } catch (err) {
    if (err instanceof ConfirmReceivedError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }

  // Notifica o vendedor (best-effort, nunca deve afetar a resposta pro cliente)
  try {
    await addSellerNotification({
      type: 'order_delivered',
      orderId,
      message: `Cliente confirmou recebimento: #${orderId.slice(-8).toUpperCase()}`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[confirm-received] falha ao notificar vendedor (best-effort):', err);
  }

  await sendOrderEmail({ ...order, id: orderId, status: 'delivered' }, 'delivered');

  return NextResponse.json({ ok: true });
}
