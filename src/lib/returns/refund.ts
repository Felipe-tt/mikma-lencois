/**
 * Quanto devolver numa devolução e se dá para estornar pela AbacatePay.
 * Pura: recebe o pedido e as peças devolvidas como estão no banco.
 *
 * A AbacatePay só estorna a cobrança inteira. Então:
 *  - devolveu o pedido todo: estorno do total pago (frete incluído, como diz
 *    a política) direto pela AbacatePay;
 *  - devolveu tudo em mais de uma vez: a última leva o que falta do total;
 *  - devolveu só parte: o valor das peças (com o desconto do pedido
 *    distribuído) volta por fora, por PIX, e a equipe registra no painel.
 */
import { paidOutside } from '@/lib/orders/internalCosts';

interface OrderItem {
  sku: string;
  quantity: number;
  unitPrice: number;
}
interface Payment {
  method?: string;
  txId?: string;
  checkoutId?: string;
  paidAt?: unknown;
  confirmedManually?: boolean;
  confirmedManuallyBy?: string;
  abacateSandbox?: boolean;
  refundStatus?: string;
  refundForReturn?: string;
}
export interface RefundOrder {
  items: OrderItem[];
  totalCents: number;
  delivery?: { priceCents?: number } | null;
  payment?: Payment;
  /** Peça nova de uma troca: o que foi pago por ela no pedido anterior. */
  troca?: { creditoPagoCents?: number; aguardandoPecas?: boolean } | null;
}

/** Pago no pedido anterior pela peça que saiu na troca (0 em compra comum). */
export const exchangeCredit = (order: Pick<RefundOrder, 'troca'>): number =>
  Math.max(0, order.troca?.creditoPagoCents ?? 0);

/**
 * O que a loja deve ao cliente quando este pedido é cancelado. Troca sem
 * diferença custou R$ 0,00 aqui: o que ele pagou está no pedido anterior, e só
 * é dele de novo depois que as peças antigas voltam para a loja.
 */
export const owedOnCancel = (order: { totalCents?: number; troca?: RefundOrder['troca'] }): number => {
  if (order.totalCents !== 0) return order.totalCents ?? 0;
  return order.troca?.aguardandoPecas ? 0 : exchangeCredit(order);
};

export interface OtherReturn {
  type?: string;
  items?: Array<{ sku: string; quantity: number }>;
  estorno?: { status?: string; cents?: number };
}

export function refundAmount(
  order: RefundOrder,
  returned: Array<{ sku: string; quantity: number }>,
  /** As outras trocas e devoluções do mesmo pedido. */
  others: OtherReturn[] = [],
): { cents: number; inteira: boolean } {
  const bought = new Map<string, number>();
  for (const i of order.items) bought.set(i.sku, (bought.get(i.sku) ?? 0) + i.quantity);
  const returnedQty = new Map<string, number>();
  for (const i of returned) returnedQty.set(i.sku, (returnedQty.get(i.sku) ?? 0) + i.quantity);
  const full = [...bought].every(([sku, q]) => (returnedQty.get(sku) ?? 0) >= q);
  // Peça que veio de uma troca: o pedido dela só cobrou a diferença. Sem o
  // crédito do pedido anterior, a devolução saía de graça para a loja.
  const credit = exchangeCredit(order);
  const paidCents = order.totalCents + credit;
  // Com crédito, a cobrança deste pedido não cobre o valor: volta por PIX.
  if (full) return { cents: paidCents, inteira: credit === 0 };
  // Devolveu tudo, em mais de uma vez: a última completa o total pago, com o
  // frete. Só contam as devoluções com o dinheiro já devolvido.
  const refunded = others.filter(o => o.type === 'devolucao' && o.estorno?.status === 'feito');
  if (refunded.length) {
    const all = new Map(returnedQty);
    for (const i of refunded.flatMap(o => o.items ?? [])) all.set(i.sku, (all.get(i.sku) ?? 0) + i.quantity);
    if ([...bought].every(([sku, q]) => (all.get(sku) ?? 0) >= q)) {
      const before = others.reduce(
        (s, o) => s + (o.estorno?.status === 'feito' ? Math.max(0, o.estorno.cents ?? 0) : 0),
        0,
      );
      return { cents: Math.max(0, paidCents - before), inteira: false };
    }
  }
  const subtotal = order.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const piecesCents = order.items.reduce(
    (s, i) => s + i.unitPrice * Math.min(returnedQty.get(i.sku) ?? 0, i.quantity),
    0,
  );
  const withoutShipping = Math.max(0, paidCents - (order.delivery?.priceCents ?? 0));
  const cents = subtotal > 0 ? Math.min(withoutShipping, Math.round((withoutShipping * piecesCents) / subtotal)) : 0;
  return { cents, inteira: false };
}

/** Qual cobrança estornar na AbacatePay, ou por que não dá. */
export function abacateCharge(
  p: Payment | undefined,
): { ok: true; kind: 'transparent' | 'checkout'; chargeId: string; sandbox: boolean } | { ok: false; motivo: string } {
  if (!p?.paidAt) return { ok: false, motivo: 'O pedido não consta como pago.' };
  if (paidOutside(p)) return { ok: false, motivo: 'O pedido foi pago por fora da AbacatePay.' };
  // Cartão no próprio site (card_) e PIX são cobranças transparentes;
  // cartão pela página da AbacatePay é um checkout (bill_).
  const transparentCard = p.method === 'card' && !!p.txId?.startsWith('card_');
  const kind = p.method === 'card' && !transparentCard ? ('checkout' as const) : ('transparent' as const);
  const chargeId = kind === 'transparent' ? p.txId : p.checkoutId;
  if (!chargeId) return { ok: false, motivo: 'Cobrança da AbacatePay não encontrada no pedido.' };
  return { ok: true, kind, chargeId, sandbox: !!p.abacateSandbox };
}

/**
 * Teto por pedido: o que já voltou (feito) ou está voltando (processando)
 * pelas outras trocas e devoluções do pedido, mais este valor, não passa do
 * total pago. Sem isso, várias devoluções do pedido inteiro registradas no
 * painel davam um estorno cada.
 */
export function orderCap(
  totalCents: number,
  others: Array<{ estorno?: { status?: string; cents?: number } }>,
  cents: number,
): { ok: true } | { ok: false; restanteCents: number } {
  const refunded = others.reduce((s, t) => {
    const e = t.estorno;
    return e && (e.status === 'feito' || e.status === 'processando') ? s + Math.max(0, e.cents ?? 0) : s;
  }, 0);
  const remainingCents = Math.max(0, totalCents - refunded);
  return cents <= remainingCents ? { ok: true } : { ok: false, restanteCents: remainingCents };
}

/**
 * Estorno do total já feito no pedido. "desta": o desta devolução, que ficou
 * sem resposta e o aviso da AbacatePay fechou depois. "outro": o pedido já
 * voltou inteiro por outro caminho. Sem isso, a nova tentativa via o pedido
 * "estornado", não estornava de novo e mandava o valor também por PIX.
 */
export function previousFullRefund(p: Payment | undefined, returnId: string): 'desta' | 'outro' | null {
  if (p?.refundStatus !== 'done') return null;
  return p.refundForReturn === returnId ? 'desta' : 'outro';
}

/** Tabela da AbacatePay: PIX de saída R$ 0,80. */
const PIX_OUT_FEE_DEFAULT = 80;
/** Acima disso não é taxa de PIX: valor gravado errado ou de propósito. */
const PIX_OUT_FEE_MAX = 500;

/**
 * Taxa somada ao PIX da devolução (o cliente recebe o valor cheio). Vem das
 * settings, que a equipe grava pelo navegador: fora de 0 a R$ 5,00 vale a
 * da tabela. Antes qualquer número passava, e um valor alto saía junto com
 * o PIX, por cima do teto do pedido.
 */
export function pixOutFee(saved: unknown): number {
  const n = typeof saved === 'number' ? saved : Number.NaN;
  return Number.isInteger(n) && n >= 0 && n <= PIX_OUT_FEE_MAX ? n : PIX_OUT_FEE_DEFAULT;
}
