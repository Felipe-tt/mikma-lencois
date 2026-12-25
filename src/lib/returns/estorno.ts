/**
 * Quanto devolver numa devolução e se dá para estornar pela AbacatePay.
 * Pura: recebe o pedido e as peças devolvidas como estão no banco.
 *
 * A AbacatePay só estorna a cobrança inteira. Então:
 *  - devolveu o pedido todo: estorno do total pago (frete incluído, como diz
 *    a política) direto pela AbacatePay;
 *  - devolveu só parte: o valor das peças (com o desconto do pedido
 *    distribuído) volta por fora, por PIX, e a equipe registra no painel.
 */
import { paidOutside } from '@/lib/orders/custosInternos';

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
}

export function refundAmount(
  order: RefundOrder,
  returned: Array<{ sku: string; quantity: number }>,
): { cents: number; inteira: boolean } {
  const bought = new Map<string, number>();
  for (const i of order.items) bought.set(i.sku, (bought.get(i.sku) ?? 0) + i.quantity);
  const returnedQty = new Map<string, number>();
  for (const i of returned) returnedQty.set(i.sku, (returnedQty.get(i.sku) ?? 0) + i.quantity);
  const full = [...bought].every(([sku, q]) => (returnedQty.get(sku) ?? 0) >= q);
  if (full) return { cents: order.totalCents, inteira: full };
  const subtotal = order.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const piecesCents = order.items.reduce(
    (s, i) => s + i.unitPrice * Math.min(returnedQty.get(i.sku) ?? 0, i.quantity),
    0,
  );
  const withoutShipping = Math.max(0, order.totalCents - (order.delivery?.priceCents ?? 0));
  const cents = subtotal > 0 ? Math.min(withoutShipping, Math.round((withoutShipping * piecesCents) / subtotal)) : 0;
  return { cents, inteira: full };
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
