import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getOrderSnap } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, validateBody, tooManyRequests } from '@/lib/platform/security';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { notifyCustomer } from '@/lib/returns/notifyCustomer';
import { createReturnIfUnchanged, listReturnsOfOrder } from '@/lib/returns/repository.server';
import { calculateExchange, OFF_SALE, saveExchangeCredit } from '@/lib/returns/reship';
import { takePieces } from '@/lib/returns/returnPieces';
import {
  RETURN_OUT_OF_WINDOW,
  defaultReturnMethod,
  buildFinalReason,
  returnMethodOptions,
  returnWindow,
} from '@/lib/returns/returnRequest';
import { returnRequestSchema } from '@/lib/returns/schema';
import { getSettings } from '@/lib/settings/settings';
import type { Order, ReturnItem } from '@/types';

/**
 * POST /api/orders/[orderId]/troca: o próprio cliente pede troca ou
 * devolução de um pedido entregue (dentro do prazo da política). Cria a
 * solicitação em `returns` para a loja aprovar no painel. As peças voltam
 * do jeito que o pedido chegou (código dos Correios ou entregador da Uber)
 * ou o cliente entrega na loja.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  if (!(await rateLimit(`troca:${uid}`, 5, 60 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`troca:${uid}`), 'Muitas tentativas. Tente de novo mais tarde.');
  }
  const parsed = await validateBody(req, returnRequestSchema, 24_576);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  const orderSnap = await getOrderSnap(orderId);
  if (!orderSnap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const order = { id: orderSnap.id, ...orderSnap.data() } as Order;
  if (order.userId !== uid) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const window = returnWindow(order);
  if (!window.ok) return NextResponse.json({ error: window.reason }, { status: 409 });
  const defective = body.defeito === true;
  if (!defective && !window.troca) return NextResponse.json({ error: RETURN_OUT_OF_WINDOW }, { status: 409 });
  if (!defective && body.semUso !== true) {
    return NextResponse.json({ error: 'Confirme que as peças não foram lavadas nem usadas.' }, { status: 400 });
  }
  const reason = buildFinalReason(defective ? 'defeito' : body.type, body.motivo, body.reason);
  if (!reason.ok) return NextResponse.json({ error: reason.error }, { status: 400 });

  const devolverPor = body.devolverPor ?? defaultReturnMethod(order);
  if (!returnMethodOptions(order).includes(devolverPor)) {
    return NextResponse.json({ error: 'Escolha como devolver as peças.' }, { status: 400 });
  }

  const fotos = body.fotos ?? [];
  const photoPathPattern = new RegExp(`^returns/${uid.replace(/[^A-Za-z0-9_-]/g, '')}/[A-Za-z0-9_-]+\\.jpg$`);
  if (fotos.some(f => !photoPathPattern.test(f))) {
    return NextResponse.json({ error: 'Foto inválida. Envie de novo.' }, { status: 400 });
  }

  // Trocas e devoluções anteriores deste pedido (filtro do status aqui, sem
  // índice composto: são poucas por pedido).
  const previous = await listReturnsOfOrder(orderId);
  if (previous.docs.some(d => ['solicitada', 'aprovada'].includes(d.get('status')))) {
    return NextResponse.json({ error: 'Já existe um pedido de troca em andamento para esta compra.' }, { status: 409 });
  }
  // Peça já trocada ou devolvida não volta de novo: sem isso, a mesma peça
  // podia gerar um segundo estorno depois de a primeira devolução concluir.
  const alreadyReturned = new Map<string, number>();
  for (const d of previous.docs) {
    if (d.get('status') === 'recusada') continue;
    for (const i of (d.get('items') ?? []) as Array<{ sku: string; quantity: number }>) {
      alreadyReturned.set(i.sku, (alreadyReturned.get(i.sku) ?? 0) + i.quantity);
    }
  }

  // Itens: só os do pedido, até a quantidade comprada que ainda não voltou.
  const items: ReturnItem[] = [];
  for (const it of body.items) {
    const bought = order.items.find(i => i.sku === it.sku);
    if (!bought) return NextResponse.json({ error: 'Esse item não é deste pedido.' }, { status: 400 });
    const taken = takePieces(order.items, it.sku, it.quantity, alreadyReturned.get(it.sku) ?? 0);
    if (!taken.length) {
      return NextResponse.json(
        { error: `"${bought.productName}" já foi trocado ou devolvido neste pedido.` },
        { status: 409 },
      );
    }
    for (const p of taken) {
      items.push({
        sku: p.sku,
        productId: p.productId,
        productName: p.productName,
        variant: p.variant,
        quantity: p.quantity,
        ...(p.swapSku ? { swapSku: p.swapSku, swapQtyPerUnit: p.swapQtyPerUnit } : {}),
      });
    }
  }

  // Troca: a peça nova, a diferença de preço e o frete do novo envio.
  let troca: Record<string, unknown> = {};
  if (body.type === 'troca') {
    const newItems = body.novos ?? [];
    if (!newItems.length || items.some(i => !newItems.some(n => n.no === i.sku))) {
      return NextResponse.json({ error: 'Escolha a peça nova de cada peça que vai trocar.' }, { status: 400 });
    }
    if (newItems.some(n => !items.some(i => i.sku === n.no))) {
      return NextResponse.json({ error: 'Peça nova sem a peça devolvida correspondente.' }, { status: 400 });
    }
    // Defeito: a mesma peça, sem defeito.
    if (defective && newItems.some(n => `${n.productId}_${n.variantId}` !== n.no)) {
      return NextResponse.json({ error: 'No defeito, a troca é pela mesma peça.' }, { status: 400 });
    }
    const r = await calculateExchange(
      order,
      items.map(i => ({ unitPrice: order.items.find(b => b.sku === i.sku)!.unitPrice, quantity: i.quantity })),
      newItems,
      defective,
      await getSettings(),
    );
    if (!r.ok) {
      // No defeito ela não escolheu peça nenhuma: diz a saída que existe.
      const error =
        defective && r.error === OFF_SALE
          ? 'Esta peça não é mais vendida. Fale com a loja pelo WhatsApp para receber o dinheiro de volta.'
          : r.error;
      return NextResponse.json({ error }, { status: 400 });
    }
    const c = r.calculo;
    troca = {
      novos: c.novos.map((it, k) => ({ ...it, no: newItems[k].no })),
      freteNovo: c.frete,
      freteCents: c.freteCents,
      diferencaCents: c.diferencaCents,
      saldoCents: c.saldoCents,
    };
  }

  const now = new Date().toISOString();
  // Confere de novo na transação: dois envios juntos (toque duplo, duas
  // abas) passavam os dois pela checagem acima e abriam duas trocas das
  // mesmas peças, cada uma com o seu estorno.
  const returnId = await createReturnIfUnchanged(orderId, previous.size, {
    orderId,
    userId: uid,
    customerName: order.customerName ?? '',
    type: body.type,
    reason: reason.reason,
    ...(body.motivo ? { motivo: body.motivo } : {}),
    ...(defective ? { defeito: true } : { semUsoConfirmado: true }),
    ...(fotos.length ? { fotos } : {}),
    devolverPor,
    items,
    ...troca,
    status: 'solicitada',
    restocked: false,
    createdAt: now,
    updatedAt: now,
    createdBy: 'cliente',
  });
  if (!returnId) {
    return NextResponse.json({ error: 'Já existe um pedido de troca em andamento para esta compra.' }, { status: 409 });
  }
  await saveExchangeCredit(orderId, order as Parameters<typeof saveExchangeCredit>[1]).catch(err =>
    console.error('[troca] crédito do pedido %s:', orderId, err),
  );
  const short = orderId.slice(-8).toUpperCase();
  let label = body.type === 'troca' ? 'troca' : 'devolução';
  if (defective) label = 'troca por defeito';
  await notifyInApp({
    type: 'new_order',
    message: `${order.customerName || 'Cliente'} pediu ${label} do pedido ${short}: "${reason.reason.slice(0, 80)}"`,
    orderId,
    url: '/painel/trocas',
  }).catch(() => {});
  await notifySeller({
    title: `Pedido de ${label}`,
    body: `#${short} · ${reason.reason.slice(0, 80)}`,
    url: '/painel/trocas',
    data: { orderId, event: 'return_requested' },
  });
  // Confirmação imediata ao cliente de que o pedido chegou (Decreto 7.962/2013, art. 5º, § 4º).
  await notifyCustomer(returnId, 'recebida');
  return NextResponse.json({ id: returnId, status: 'solicitada' });
}
