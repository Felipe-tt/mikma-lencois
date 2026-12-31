import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getUserSnap } from '@/lib/auth/repository.server';
import { StockError } from '@/lib/inventory/errors';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { revalidateStock } from '@/lib/inventory/revalidateStock';
import { ORDER_CPF_FIELD } from '@/lib/orders/couponUsage';
import { LATE_PAYMENT_TEXT, latePaymentWaiting } from '@/lib/orders/latePayment';
import { completePayer, payerFromProfile } from '@/lib/orders/payer';
import { paymentWindowMs } from '@/lib/orders/paymentWindow';
import { MAX_PENDING_ORDERS_PER_USER } from '@/lib/orders/pendingLimit';
import { orderCpfHash } from '@/lib/orders/pendingOrders';
import {
  countPendingOrdersOf,
  getInventorySnaps,
  getOrderSnap,
  ReservedUnitsError,
  saveRegeneratedPix,
} from '@/lib/orders/repository.server';
import { RESERVED_UNITS_CODE, maxReservedUnits, reservedUnitsMessage, unitsOf } from '@/lib/orders/reservedUnits';
import { pendingUnitsInTx } from '@/lib/orders/reservedUnitsTx';
import { sanitizePixDescription } from '@/lib/payments/abacatepay';
import { ABACATEPAY_BASE, abacatePayKey, createPixWithRetry, parseAbacateData } from '@/lib/payments/abacatepayApi';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { withPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, getClientIp, tooManyRequests } from '@/lib/platform/security';
import { getPauseNoticeNow, getSettings } from '@/lib/settings/settings';

interface StockItem {
  productId: string;
  sku: string;
  quantity: number;
  swapSku?: string;
  swapQtyPerUnit?: number;
}

const reservedUnitsRefusal = (message: string) =>
  NextResponse.json({ error: message, code: RESERVED_UNITS_CODE }, { status: 409 });

// Ver nota em create-pix/route.ts: ambiente é decidido por qual key é
// usada. Precisa usar a MESMA que gerou o pedido original — regenerar
// um PIX de teste com a key de produção (ou vice-versa) criaria uma
// cobrança no ambiente errado, e o webhook de confirmação nunca bateria
// (o txId novo pertenceria a um ambiente diferente do resto do pedido).

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const ip = getClientIp(req);
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;

  // Dual rate limit: por IP e por usuário (mais restrito)
  const ipKey = `regen-pix:ip:${ip}`;
  const uidKey = `regen-pix:uid:${uid}`;
  if (!(await rateLimit(ipKey, 20, 60 * 60 * 1000)) || !(await rateLimit(uidKey, 5, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(uidKey));
  }

  const snap = await getOrderSnap(orderId);
  if (!snap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  const order = snap.data()!;
  if (order.userId !== uid) return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
  const allowedStatuses = ['pending_payment', 'payment_expired'];
  if (!allowedStatuses.includes(order.status as string)) {
    return NextResponse.json({ error: 'Este pedido não pode mais receber um novo PIX.' }, { status: 400 });
  }

  // Só pedido de PIX: num pedido de cartão o PIX novo ficava com o método
  // "card", a conferência de pagamento consultava o lugar errado e o valor
  // era o do cartão.
  if ((order.payment as { method?: string } | undefined)?.method !== 'pix') {
    return NextResponse.json({ error: 'Este pedido não é de PIX.' }, { status: 400 });
  }

  if (latePaymentWaiting(order.payment)) return NextResponse.json({ error: LATE_PAYMENT_TEXT }, { status: 409 });

  // PIX atual ainda vale: devolve o mesmo. Dois QR válidos ao mesmo tempo
  // deixavam o cliente pagar duas vezes o mesmo pedido.
  const current = (order.payment ?? {}) as {
    txId?: string;
    pixQrCode?: string;
    pixCopyPaste?: string;
    expiresAt?: { toDate?: () => Date } | string | null;
  };
  const currentExp =
    typeof current.expiresAt === 'string' ? new Date(current.expiresAt) : current.expiresAt?.toDate?.();
  if (
    order.status === 'pending_payment' &&
    current.pixCopyPaste &&
    currentExp &&
    currentExp.getTime() > Date.now() + 60_000
  ) {
    return NextResponse.json({
      orderId,
      txId: current.txId,
      qrCode: current.pixQrCode,
      copyPaste: current.pixCopyPaste,
      expiresAt: currentExp.toISOString(),
      totalCents: order.totalCents,
    });
  }

  // Vendas pausadas no painel: nenhum pagamento novo (o PIX que já estava
  // valendo continua). Antes um pedido antigo gerava PIX novo na pausa.
  const paused = await getPauseNoticeNow();
  if (paused) return NextResponse.json({ error: paused, code: 'sales_paused' }, { status: 503 });

  const createdAtMs = new Date(order.createdAt?.toDate?.() ?? order.createdAt).getTime();
  // Mesmo prazo do cron expire-orders: depois disso o pedido é cancelado.
  if (Number.isFinite(createdAtMs) && Date.now() - createdAtMs > paymentWindowMs(order)) {
    return NextResponse.json(
      {
        error: order.troca
          ? 'O prazo para pagar a peça nova acabou. Fale com a loja para liberar de novo.'
          : 'O prazo de pagamento deste pedido acabou. Faça um novo pedido.',
      },
      { status: 400 },
    );
  }

  // Quando o PIX expira, o webhook (transparent.expired) já liberou a reserva
  // de estoque. Voltar pra pending_payment sem reservar de novo deixava
  // reserved negativo depois (confirmOrderPaid/cancelamento decrementam de
  // novo) e o "disponível" inflado, ou seja, overselling. Aqui só uma
  // checagem prévia, pra não gerar cobrança se já não há estoque; a reserva
  // de verdade acontece na transação lá embaixo.
  const stockLines = expandStockLines((order.items ?? []) as StockItem[]);
  // Reativar um pedido vencido reserva o estoque de novo: entra no teto de
  // peças em pedidos não pagos por cliente (conta e CPF), como um pedido
  // novo. Sem isso, pedidos vencidos reativados em série passavam do teto.
  const orderUnits = unitsOf(order.items);
  let unitLimit = 0;
  let cpfHashes: Array<string | null> = [];
  if (order.status === 'payment_expired') {
    const [settings, profileHash] = await Promise.all([getSettings(), orderCpfHash(uid)]);
    unitLimit = maxReservedUnits(settings.maxReservedUnitsPerCustomer);
    const orderHash = order[ORDER_CPF_FIELD];
    cpfHashes = [profileHash, typeof orderHash === 'string' ? orderHash : null];
    // Antes de gerar a cobrança; a conferência que vale é a da transação.
    const pending = await pendingUnitsInTx(null, uid, cpfHashes, orderId);
    if (pending.units + orderUnits > unitLimit) {
      return reservedUnitsRefusal(
        reservedUnitsMessage(unitLimit, pending.units, orderUnits, pending.otherAccountUnits),
      );
    }
  }
  if (order.status === 'payment_expired') {
    // O pedido volta a segurar estoque: vale o mesmo teto de pendentes da
    // criação. Sem isso, pedidos vencidos reativados um a um passavam do
    // teto e uma conta segurava mais estoque do que a criação deixa.
    const pending = await countPendingOrdersOf(uid, MAX_PENDING_ORDERS_PER_USER);
    if (pending.size >= MAX_PENDING_ORDERS_PER_USER) {
      return NextResponse.json(
        { error: 'Você já tem pedidos aguardando pagamento. Conclua ou cancele um deles para pagar este.' },
        { status: 409 },
      );
    }
    const invSnaps = await getInventorySnaps(stockLines.map(l => l.sku));
    for (let i = 0; i < stockLines.length; i++) {
      const inv = invSnaps[i];
      // Sem documento de estoque = opção apagada: indisponível, como ao
      // fazer o pedido (placeOrder). Antes passava e cobrava um item que a
      // loja não vende mais.
      const available = inv.exists ? (inv.data()!.quantity ?? 0) - (inv.data()!.reserved ?? 0) : 0;
      if (available < stockLines[i].quantity) {
        return NextResponse.json(
          { error: 'Um dos itens deste pedido não tem mais estoque. Faça um novo pedido.' },
          { status: 409 },
        );
      }
    }
  }

  // Carrega dados do usuário para customer
  const userSnap = await getUserSnap(uid);
  const userData = withPii(userSnap.data());
  // Nome do mesmo jeito que no pedido; CPF e celular só se válidos.
  const customerData = completePayer(payerFromProfile(userData));

  const abacateSandbox = !!(order.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;
  const ABACATEPAY_KEY = abacatePayKey(abacateSandbox);
  if (!ABACATEPAY_KEY) {
    console.error(abacateSandbox ? 'ABACATEPAY_SANDBOX_API_KEY not set' : 'ABACATEPAY_API_KEY not set');
    return NextResponse.json({ error: 'Pagamento indisponível no momento. Tente em alguns minutos.' }, { status: 500 });
  }

  const pixPayload: Record<string, unknown> = {
    method: 'PIX',
    data: {
      amount: order.totalCents,
      // Ver nota em src/lib/payments/abacatepay.ts: AbacatePay rejeita caractere fora do ASCII básico.
      description: sanitizePixDescription(
        `Pedido #${orderId.slice(-8).toUpperCase()}${abacateSandbox ? ' - TESTE' : ''}`,
      ),
      expiresIn: 900,
      externalId: orderId,
      ...(customerData ? { customer: customerData } : {}),
    },
  };

  // Uma nova tentativa em falha de rede/5xx: com o mesmo externalId a
  // AbacatePay devolve o PIX pendente já criado (docs v2), sem cobrança dupla.
  const pixRes = await createPixWithRetry(() =>
    fetch(`${ABACATEPAY_BASE}/transparents/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ABACATEPAY_KEY}` },
      body: JSON.stringify(pixPayload),
      signal: AbortSignal.timeout(10000),
    }),
  );

  if (!pixRes.ok) {
    const detail = await pixRes.text();
    console.error('[regenerate-pix] AbacatePay error:', pixRes.status, detail);
    return NextResponse.json({ error: 'Erro ao gerar PIX' }, { status: 502 });
  }

  const pix = parseAbacateData<{
    id?: string;
    brCode?: string;
    brCodeBase64?: string;
    expiresAt?: string;
    platformFee?: number;
  }>(await pixRes.text());
  if (!pix?.id || !pix.brCode) {
    console.error('[regenerate-pix] AbacatePay respondeu PIX sem o código');
    return NextResponse.json({ error: 'Erro ao gerar PIX' }, { status: 502 });
  }
  const nowIso = new Date().toISOString();

  // Transação: relê o status (o webhook pode ter confirmado o pagamento do
  // QR antigo enquanto este PIX era gerado, e um update cego voltaria um
  // pedido pago pra pending_payment) e, se o PIX tinha expirado, reserva o
  // estoque de novo de forma atômica.
  try {
    await saveRegeneratedPix({
      orderId,
      uid,
      stockLines,
      orderUnits,
      limits: { unitLimit, cpfHashes },
      pix,
      nowIso,
    });
  } catch (err) {
    if (err instanceof StockError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof ReservedUnitsError) return reservedUnitsRefusal(err.message);
    throw err;
  }
  revalidateStock(stockLines.map(l => l.productId));

  return NextResponse.json({
    orderId,
    txId: pix.id,
    qrCode: pix.brCodeBase64,
    copyPaste: pix.brCode,
    expiresAt: pix.expiresAt,
    totalCents: order.totalCents,
  });
}
