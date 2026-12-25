/**
 * "Caixa" de frete, registra quanto foi realmente COBRADO do cliente em
 * frete (shippingCents, já com frete grátis aplicado quando for o caso) vs.
 * quanto foi de fato GASTO nas transportadoras (Uber Direct real; Correios/
 * Jadlog estimado pelo valor cotado, no despacho manual)
 * no momento do despacho.
 *
 * saldo = collectedCents - spentCents
 *
 * Um saldo negativo grande significa que o frete grátis está saindo do
 * bolso da loja. Usado por computeShippingOptions() para desligar o frete
 * grátis automaticamente (silenciosamente, sem o cliente perceber) quando o
 * prejuízo acumulado passa do teto configurado em settings.freeShippingMaxLossCents.
 */
import 'server-only';

import { FieldValue, type DocumentReference, type DocumentSnapshot } from 'firebase-admin/firestore';

import { adminDb } from '@/lib/firebase/admin';
import { CUSTOS_COLLECTION, CUSTOS_DOC } from '@/lib/orders/constants';
import { comCustosInternos } from '@/lib/orders/custosInternos';
import type { CustosInternos } from '@/lib/orders/types';
import { coletaComCustos, custosTrocaRef } from '@/lib/returns/custosTroca';
import type { CustosTroca } from '@/lib/returns/types';
import { isManualDispatch, type CarrierKey } from '@/lib/shipping/carriers';
import { uberSpentCents, type UberCostFields } from '@/lib/shipping/uberCost';

export { uberSpentCents };

const LEDGER_REF = () => adminDb.collection('stats').doc('shipping-ledger');

interface ShippingLedger {
  collectedCents: number;
  spentCents: number;
  balanceCents: number;
  updatedAt?: string;
}

/**
 * Frete grátis suspenso pelo teto de prejuízo do caixa de frete
 * (settings.freeShippingMaxLossCents). A mesma regra vale na cotação e no
 * que o site anuncia (faixa, carrinho, cabeçalho): a oferta some junto,
 * senão o site prometia frete grátis e cobrava (CDC art. 30 e 35).
 */
export function freeShippingSuspended(
  settings: { freeShippingMaxLossCents?: number },
  ledgerBalanceCents: number | undefined,
): boolean {
  const maxLossCents = settings.freeShippingMaxLossCents ?? 0;
  return maxLossCents > 0 && ledgerBalanceCents !== undefined && ledgerBalanceCents <= -maxLossCents;
}

/** Lê o saldo atual do caixa de frete. Nunca lança, retorna saldo 0 em caso de erro (fail-open pra não travar cotações). */
export async function getShippingLedgerBalanceCents(): Promise<number> {
  try {
    const snap = await LEDGER_REF().get();
    if (!snap.exists) return 0;
    const data = snap.data()!;
    const collected = data.collectedCents ?? 0;
    const spent = data.spentCents ?? 0;
    return collected - spent;
  } catch (err) {
    console.warn('[shipping-ledger] falha ao ler saldo, assumindo 0:', err);
    return 0;
  }
}

/** Registra que o cliente pagou X de frete (chamado quando o pagamento é confirmado). Negativo: frete devolvido no estorno. */
export async function recordShippingCollected(cents: number): Promise<void> {
  if (!cents) return;
  await LEDGER_REF().set(
    { collectedCents: FieldValue.increment(cents), updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

/** Registra que a loja gastou X de verdade com a transportadora (chamado no despacho). */
export async function recordShippingSpent(cents: number): Promise<void> {
  if (!cents) return;
  await LEDGER_REF().set(
    { spentCents: FieldValue.increment(cents), updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

// Pedido pago e não cancelado: o frete dele está no caixa. Cancelado pago
// vira estorno integral (frete incluso), então sai.
const COLLECTED_STATUSES = new Set(['paid', 'preparing', 'shipped', 'delivered']);
const SHIPPED_STATUSES = new Set(['shipped', 'delivered']);

interface LedgerOrder {
  status?: string;
  shippingCents?: number;
  payment?: { abacateSandbox?: boolean; refundStatus?: string };
  delivery?: UberCostFields & { carrier?: string; realPriceCents?: number; uberSandbox?: boolean };
}

/**
 * Caixa de frete a partir dos pedidos que existem. Pedido apagado some da
 * conta sozinho; pedido de teste (Dev Mode / sandbox da Uber) não entra.
 */
export function ledgerFromOrders(orders: LedgerOrder[]): { collectedCents: number; spentCents: number } {
  let collectedCents = 0;
  let spentCents = 0;
  for (const o of orders) {
    // Estorno total (devolução inteira ou estorno feito na AbacatePay) devolve
    // o frete junto, mesmo com o pedido ainda "entregue": não fica no caixa.
    if (!o.payment?.abacateSandbox && o.payment?.refundStatus !== 'done' && COLLECTED_STATUSES.has(o.status ?? '')) {
      collectedCents += Math.max(0, o.shippingCents ?? 0);
    }
    const d = o.delivery;
    if (!d || d.uberSandbox) continue;
    if (typeof d.shippingCostCents === 'number') {
      // Gravado no despacho: a transportadora cobrou, mesmo se cancelou depois.
      spentCents += uberSpentCents(d);
    } else if (SHIPPED_STATUSES.has(o.status ?? '') && isManualDispatch((d.carrier ?? '') as CarrierKey)) {
      // Pedidos antigos, de antes do campo: o valor cotado era o custo estimado.
      spentCents += Math.max(0, d.realPriceCents ?? 0);
    }
  }
  return { collectedCents, spentCents };
}

/**
 * Caixa de frete gravado (uma leitura): o painel abre com ele. Sem o
 * documento ainda, refaz a partir dos pedidos.
 */
export async function readShippingLedger(): Promise<ShippingLedger> {
  const snap = await LEDGER_REF().get();
  if (!snap.exists) return recomputeShippingLedger();
  const d = snap.data()!;
  const collectedCents = d.collectedCents ?? 0;
  const spentCents = d.spentCents ?? 0;
  const at = d.updatedAt as { toDate?: () => Date } | undefined;
  return {
    collectedCents,
    spentCents,
    balanceCents: collectedCents - spentCents,
    updatedAt: at?.toDate?.().toISOString(),
  };
}

const ORDER_FIELDS = [
  'status',
  'shippingCents',
  'payment.abacateSandbox',
  'payment.refundStatus',
  'delivery.carrier',
  'delivery.shippingCostCents',
  'delivery.realPriceCents',
  'delivery.uberSandbox',
  'delivery.uberDirectDeliveryId',
  'delivery.uberFinalFeeCents',
  'delivery.uberReturn',
];
const CUSTOS_FIELDS = ['shippingCostCents', 'uberFinalFeeCents', 'uberReturnFees', 'realPriceCents'];
const TROCA_CUSTOS_FIELDS = ['coletaDeliveryId', 'coletaFeeCents', 'coletaSandbox'];
// Status fora de COLLECTED_STATUSES (types/index.ts, OrderStatus).
const NOT_COLLECTED_STATUSES = ['pending_payment', 'payment_expired', 'cancelled'];
const GET_ALL_CHUNK = 300;

async function getAllSelected(refs: DocumentReference[], fieldMask: string[]): Promise<DocumentSnapshot[]> {
  const out: DocumentSnapshot[] = [];
  for (let i = 0; i < refs.length; i += GET_ALL_CHUNK) {
    out.push(...(await adminDb.getAll(...refs.slice(i, i + GET_ALL_CHUNK), { fieldMask })));
  }
  return out.filter(s => s.exists);
}

/** Custo da coleta de uma troca pela Uber (teste da Uber não entra). */
function coletaSpentCents(c: unknown): number {
  const coleta = c as { feeCents?: unknown; sandbox?: unknown } | undefined;
  if (!coleta || coleta.sandbox) return 0;
  return typeof coleta.feeCents === 'number' && Number.isFinite(coleta.feeCents)
    ? Math.max(0, Math.round(coleta.feeCents))
    : 0;
}

/** O custo do pedido pode vir dos custos internos (se não, o pedido não muda a conta, ver ledgerFromOrders). */
function custosMatter(o: LedgerOrder): boolean {
  const d = o.delivery;
  if (!d || d.uberSandbox) return false;
  return (
    typeof d.shippingCostCents === 'number' ||
    (SHIPPED_STATUSES.has(o.status ?? '') && isManualDispatch((d.carrier ?? '') as CarrierKey))
  );
}

/**
 * Refaz o caixa de frete a partir dos pedidos (ao apagar pedido, no botão
 * Recalcular e 1 vez por dia). Mesmo resultado de somar todos os pedidos,
 * mas lê só os que podem entrar na conta: os pagos, os outros com custo de
 * envio gravado (no pedido antigo ou nos custos internos) e os custos
 * internos só desses. PIX vencido e pedido sem despacho ficam de fora.
 */
export async function recomputeShippingLedger(): Promise<ShippingLedger> {
  const orders = adminDb.collection('orders');
  // Custos de pedidos novos ficam em orders/{id}/interno/custos; os
  // antigos ainda têm os campos no pedido (comCustosInternos junta os dois).
  const [collectedSnap, legacySnap, custosSnap, coletasSnap] = await Promise.all([
    orders
      .where('status', 'in', [...COLLECTED_STATUSES])
      .select(...ORDER_FIELDS)
      .get(),
    orders
      .where('status', 'in', NOT_COLLECTED_STATUSES)
      .orderBy('delivery.shippingCostCents')
      .select(...ORDER_FIELDS)
      .get(),
    adminDb
      .collectionGroup(CUSTOS_COLLECTION)
      .orderBy('shippingCostCents')
      .select(...CUSTOS_FIELDS)
      .get(),
    // Entregador da Uber que buscou as peças de uma troca: a loja pagou
    // (coleta-uber soma no caixa ao chamar). Sem isso a conta diária
    // apagava esse gasto.
    // O valor fica nos custos internos da troca (troca nova) ou em
    // coletaUber (antiga): lê as trocas com coleta e os custos delas.
    adminDb
      .collection('returns')
      .orderBy('coletaUber.deliveryId')
      .select('coletaUber.deliveryId', 'coletaUber.feeCents', 'coletaUber.sandbox')
      .get(),
  ]);
  const byId = new Map<string, LedgerOrder>();
  for (const d of [...collectedSnap.docs, ...legacySnap.docs]) byId.set(d.id, d.data() as LedgerOrder);

  const custos = new Map<string, CustosInternos>();
  for (const c of custosSnap.docs) {
    const order = c.ref.parent.parent;
    if (c.id === CUSTOS_DOC && order?.parent.id === 'orders') custos.set(order.id, c.data() as CustosInternos);
  }
  // Pedido não pago com custo só nos custos internos (despachado e cancelado
  // depois). Pedido apagado não volta no getAll e sai da conta.
  const missing = [...custos.keys()].filter(id => !byId.has(id)).map(id => orders.doc(id));
  for (const s of await getAllSelected(missing, ORDER_FIELDS)) byId.set(s.id, s.data() as LedgerOrder);
  // Custos internos sem shippingCostCents ainda podem mudar a conta do pedido
  // despachado (taxa final da Uber, custo cotado do envio manual antigo).
  const custosRefs = [...byId]
    .filter(([id, o]) => !custos.has(id) && custosMatter(o))
    .map(([id]) => orders.doc(id).collection(CUSTOS_COLLECTION).doc(CUSTOS_DOC));
  for (const s of await getAllSelected(custosRefs, CUSTOS_FIELDS)) {
    custos.set(s.ref.parent.parent!.id, s.data() as CustosInternos);
  }

  const fromOrders = ledgerFromOrders(
    [...byId].map(([id, o]) => (o.delivery ? { ...o, delivery: comCustosInternos(o.delivery, custos.get(id)) } : o)),
  );
  const collectedCents = fromOrders.collectedCents;
  const custosTroca = new Map<string, CustosTroca>();
  for (const s of await getAllSelected(
    coletasSnap.docs.map(d => custosTrocaRef(d.ref)),
    TROCA_CUSTOS_FIELDS,
  )) {
    custosTroca.set(s.ref.parent.parent!.id, s.data() as CustosTroca);
  }
  const coletasCents = coletasSnap.docs.reduce(
    (t, d) =>
      t + coletaSpentCents(coletaComCustos(d.get('coletaUber') as { deliveryId?: string }, custosTroca.get(d.id))),
    0,
  );
  const spentCents = fromOrders.spentCents + coletasCents;
  await LEDGER_REF().set({ collectedCents, spentCents, updatedAt: FieldValue.serverTimestamp() });
  return { collectedCents, spentCents, balanceCents: collectedCents - spentCents, updatedAt: new Date().toISOString() };
}
