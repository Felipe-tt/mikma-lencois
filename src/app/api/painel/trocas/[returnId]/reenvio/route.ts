import { randomBytes } from 'crypto';

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { revalidateOrderStock } from '@/lib/inventory/revalidateStock';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { notifyCustomer } from '@/lib/returns/notifyCustomer';
import {
  createReplacementOrder,
  releaseReplacementShipping,
  type ReturnWithReplacement as Troca,
} from '@/lib/returns/replacement.server';
import { getReturnSnap } from '@/lib/returns/repository.server';

/**
 * Pedido da peça nova de uma troca (equipe).
 * POST (ao aprovar): cria o pedido com a peça nova e reserva o estoque.
 *   Saldo a pagar: o pedido fica aguardando o PIX do cliente (diferença de
 *   preço e frete). Sem nada a pagar: já entra como pago. Em qualquer caso
 *   o envio fica travado até as peças antigas chegarem.
 *   Cancelado por falta de pagamento: cria outro e avisa o cliente.
 * PATCH (ao concluir): libera o envio da peça nova e diz como ela está.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'troca-reenvio', who.uid, 20);
  if (limited) return limited;

  const orderId = `ord_${randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();

  // Uma transação só: confere a troca, reserva o estoque e cria o pedido.
  const r = await createReplacementOrder(returnId, orderId, now);
  if ('criado' in r) revalidateOrderStock(r.items);

  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status });
  const id = 'existe' in r ? String(r.existe) : r.criado;

  // Nada a pagar: o pedido já entra como pago (debita o estoque reservado).
  // Também na repetição: se a confirmação falhou depois de criar o pedido,
  // ele ficava aguardando pagamento e o cron cancelava em 48 h. Pedido já
  // pago não muda (confirmOrderPaid ignora quem não está aguardando).
  if (r.saldo <= 0) {
    await confirmOrderPaid(id, `troca-${returnId}`, `Troca do pedido #${r.short}: nada a pagar`, {
      uid: who.uid,
      note: 'Troca sem valor a pagar',
    });
  }
  // Na aprovação quem avisa é o e-mail dela, que já leva o valor.
  if ('criado' in r && r.saldo > 0 && r.avisado) await notifyCustomer(returnId, 'pagar');
  return NextResponse.json({ orderId: id, aPagarCents: Math.max(0, r.saldo) });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const t = (await getReturnSnap(returnId)).data() as Troca | undefined;
  if (!t?.reenvioOrderId) return NextResponse.json({ ok: true, nada: true });
  if (t.status !== 'concluida') {
    return NextResponse.json(
      { error: 'Conclua a troca (peças conferidas) antes de liberar o envio.' },
      { status: 409 },
    );
  }
  const situacao = await releaseReplacementShipping(t.reenvioOrderId);
  return NextResponse.json({ ok: true, orderId: t.reenvioOrderId, situacao });
}
