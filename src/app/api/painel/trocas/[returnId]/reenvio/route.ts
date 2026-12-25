import { randomBytes } from 'crypto';

import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import { custosRef } from '@/lib/orders/custosInternos';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { creditoPagoDaTroca, type FreteReenvio } from '@/lib/returns/reenvio';
import type { Order, OrderItem, ReturnRequest } from '@/types';

/**
 * Pedido da peça nova de uma troca (equipe).
 * POST (ao aprovar): cria o pedido com a peça nova e reserva o estoque.
 *   Saldo a pagar: o pedido fica aguardando o PIX do cliente (diferença de
 *   preço e frete). Sem nada a pagar: já entra como pago. Em qualquer caso
 *   o envio fica travado até as peças antigas chegarem.
 * PATCH (ao concluir): libera o envio da peça nova.
 */
type Troca = ReturnRequest & {
  defeito?: boolean;
  novos?: Array<OrderItem & { no: string }>;
  freteNovo?: FreteReenvio;
  freteCents?: number;
  saldoCents?: number;
  reenvioOrderId?: string;
};

export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'troca-reenvio', who.uid, 20);
  if (limited) return limited;

  const retRef = adminDb.collection('returns').doc(returnId);
  const orderId = `ord_${randomBytes(8).toString('hex')}`;
  const orderRef = adminDb.collection('orders').doc(orderId);
  const now = new Date().toISOString();

  // Uma transação só: confere a troca, reserva o estoque e cria o pedido.
  const r = await adminDb.runTransaction(async tx => {
    const snap = await tx.get(retRef);
    if (!snap.exists) return { error: 'Troca não encontrada', status: 404 } as const;
    const t = { id: snap.id, ...snap.data() } as Troca;
    const jaCriado = t.reenvioOrderId;
    if (jaCriado) {
      return { existe: jaCriado, saldo: t.saldoCents ?? 0, short: t.orderId.slice(-8).toUpperCase() } as const;
    }
    if (t.type !== 'troca' || !t.novos?.length || !t.freteNovo) {
      return { error: 'Esta troca não tem peça nova escolhida.', status: 400 } as const;
    }
    if (t.status !== 'aprovada') return { error: 'Aprove a troca antes.', status: 409 } as const;
    const original = (await tx.get(adminDb.collection('orders').doc(t.orderId))).data() as Order | undefined;
    if (!original) return { error: 'Pedido original não encontrado', status: 404 } as const;

    const items: OrderItem[] = t.novos.map(({ no: _no, ...it }) => it);
    const lines = expandStockLines(items);
    const invRefs = lines.map(l => adminDb.collection('inventory').doc(l.sku));
    const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
    for (let i = 0; i < lines.length; i++) {
      const inv = invSnaps[i].data();
      if (inv && (inv.quantity ?? 0) - (inv.reserved ?? 0) < lines[i].quantity) {
        return {
          error: `Sem estoque da peça nova (${items.find(it => it.sku === lines[i].sku)?.productName ?? lines[i].sku}). Combine outra peça com o cliente.`,
          status: 409,
        } as const;
      }
    }
    lines.forEach((l, i) => {
      if (invSnaps[i].exists) {
        tx.update(invRefs[i], { reserved: FieldValue.increment(l.quantity), updatedAt: FieldValue.serverTimestamp() });
      }
    });

    const productsCents = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const freteCents = t.freteCents ?? 0;
    const saldo = t.saldoCents ?? 0;
    const totalCents = Math.max(0, saldo);
    const f = t.freteNovo;
    const short = t.orderId.slice(-8).toUpperCase();
    // Quanto das peças devolvidas o cliente pagou de verdade: numa troca
    // desta peça depois, conta como pago (lib/returns/reenvio.ts).
    const devolvidosCents = (t.items ?? []).reduce(
      (s, i) => s + (original.items?.find(b => b.sku === i.sku)?.unitPrice ?? 0) * i.quantity,
      0,
    );
    const creditoPagoCents = creditoPagoDaTroca(
      original as Parameters<typeof creditoPagoDaTroca>[0],
      devolvidosCents,
      saldo,
    );
    tx.set(orderRef, {
      userId: original.userId,
      customerName: original.customerName ?? '',
      customerEmail: original.customerEmail ?? '',
      items,
      address: original.address,
      status: 'pending_payment',
      productsCents,
      shippingCents: freteCents,
      // As peças devolvidas pagam a peça nova: entram como desconto.
      discountCents: productsCents + freteCents - totalCents,
      totalCents,
      payment: {
        method: 'pix',
        abacateSandbox: !!(original.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox,
      },
      delivery: {
        carrier: f.carrier,
        label: f.label,
        priceCents: freteCents,
        estimatedDays: f.estimatedDays,
        uberSandbox: f.uberSandbox,
      },
      selectedShipping: { carrier: f.carrier, label: f.label, priceCents: freteCents, estimatedDays: f.estimatedDays },
      troca: { returnId, origemOrderId: t.orderId, aguardandoPecas: true, creditoPagoCents },
      timeline: [{ status: 'created', at: now, note: `Peça nova da troca do pedido #${short}` }],
      createdAt: now,
      updatedAt: now,
    });
    // Custo real do frete: fora do pedido, que o cliente lê (lib/orders/custosInternos.ts).
    tx.set(custosRef(orderRef), { realPriceCents: f.realPriceCents });
    tx.update(retRef, { reenvioOrderId: orderId, updatedAt: FieldValue.serverTimestamp() });
    return { criado: orderId, saldo, short, items } as const;
  });
  if ('criado' in r) revalidarEstoqueDoPedido(r.items);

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
  return NextResponse.json({ orderId: id, aPagarCents: Math.max(0, r.saldo) });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const t = (await adminDb.collection('returns').doc(returnId).get()).data() as Troca | undefined;
  if (!t?.reenvioOrderId) return NextResponse.json({ ok: true, nada: true });
  if (t.status !== 'concluida') {
    return NextResponse.json(
      { error: 'Conclua a troca (peças conferidas) antes de liberar o envio.' },
      { status: 409 },
    );
  }
  const ref = adminDb.collection('orders').doc(t.reenvioOrderId);
  const b = adminDb.batch();
  b.update(ref, {
    'troca.aguardandoPecas': false,
    updatedAt: FieldValue.serverTimestamp(),
    ...timelineNoPedido(b, ref, {
      status: 'paid',
      at: new Date().toISOString(),
      note: 'Peças da troca conferidas: liberado para envio',
    }),
  });
  await b.commit();
  return NextResponse.json({ ok: true, orderId: t.reenvioOrderId });
}
