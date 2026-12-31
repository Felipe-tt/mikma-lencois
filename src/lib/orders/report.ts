import { refundedCents } from '@/lib/orders/refunded';
import { dayStartBr, monthStartBr, TIME_ZONE } from '@/lib/utils/format';

/**
 * Contas dos Relatórios e do Início, num lugar só e testadas.
 *
 * Dois tipos de pedido pago não são venda nova:
 * - pedido de teste (modo de teste do pagamento): o dinheiro não existe.
 *   O caixa de frete já ignorava; os relatórios somavam como faturamento.
 * - peça nova de uma troca: as peças devolvidas pagam a nova. Só a
 *   diferença paga pelo cliente é dinheiro novo. Antes ela contava como
 *   mais um pedido, a peça aparecia de novo em "mais vendidos" e o crédito
 *   da troca inflava "Produtos" e "Descontos (cupons)".
 */

interface Item {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
}
export interface ReportOrder {
  items: Item[];
  totalCents: number;
  discountCents?: number;
  payment?: unknown;
  troca?: unknown;
}

export const isTest = (o: { payment?: unknown }) =>
  !!(o.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;

const isExchange = (o: object) => !!(o as { troca?: unknown }).troca;

/** Status de pedido pago (venda). Cancelado e PIX vencido ficam de fora. */
export const PAID_STATUSES = ['paid', 'preparing', 'shipped', 'delivered'] as const;

/**
 * Dinheiro todo devolvido: estorno total feito ou devoluções parciais que
 * somam o pedido inteiro. O pedido pode continuar "pago" ou "entregue"
 * (devolução depois da entrega), mas não é mais venda.
 */
export function fullyRefunded(o: { totalCents: number; payment?: unknown }): boolean {
  if ((o.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done') return true;
  return o.totalCents > 0 && refundedCents(o) >= o.totalCents;
}

/**
 * Momento da venda em ms: o pagamento (payment.paidAt, Timestamp do
 * Firestore). Pedido sem paidAt cai no createdAt (string ISO).
 */
export function saleMs(o: { payment?: unknown; createdAt?: unknown }): number {
  const ms = (v: unknown): number => {
    if (!v) return 0;
    if (typeof v === 'object') {
      if (typeof (v as { toMillis?: unknown }).toMillis === 'function') {
        return (v as { toMillis: () => number }).toMillis();
      }
      if ('seconds' in v) return Number((v as { seconds: number }).seconds) * 1000 || 0;
      if (v instanceof Date) return v.getTime() || 0;
    }
    return Date.parse(String(v)) || 0;
  };
  return ms((o.payment as { paidAt?: unknown } | undefined)?.paidAt) || ms(o.createdAt);
}

const productsOf = (o: ReportOrder) => o.items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);

/** Taxa do cartão repassada ao cliente (gravada no pedido desde a criação). */
const cardFeeOf = (o: ReportOrder) => {
  const p = o.payment as { method?: string; cardFeeCents?: unknown } | undefined;
  return p?.method === 'card' && typeof p.cardFeeCents === 'number' && p.cardFeeCents > 0
    ? Math.round(p.cardFeeCents)
    : 0;
};

/**
 * Produtos, frete, taxa do cartão e desconto do pedido, com produtos +
 * frete + taxa - desconto = total. Frete = total - produtos + desconto -
 * taxa: bate mesmo em pedido antigo sem shippingCents gravado. Antes a taxa
 * do cartão entrava como frete ("repassado às transportadoras"). Na troca,
 * só a diferença paga: frete primeiro, o resto como produto, sem desconto.
 */
export function orderParts(o: ReportOrder): {
  produtos: number;
  frete: number;
  desconto: number;
  taxaCartao: number;
} {
  const discount = o.discountCents ?? 0;
  const rest = Math.max(0, o.totalCents - productsOf(o) + discount);
  if (isExchange(o)) {
    const exchangeShipping = Math.min(rest, o.totalCents);
    return { produtos: o.totalCents - exchangeShipping, frete: exchangeShipping, desconto: 0, taxaCartao: 0 };
  }
  const cardFee = Math.min(cardFeeOf(o), rest);
  return { produtos: productsOf(o), frete: rest - cardFee, desconto: discount, taxaCartao: cardFee };
}

export interface SalesSummary {
  revenue: number;
  orders: number;
  avgTicket: number;
  refundedCents: number;
  /** Parte do devolvido que é de pedidos devolvidos inteiros (fora do total e dos produtos). */
  fullyRefundedCents: number;
  productsCents: number;
  shippingCents: number;
  discountCents: number;
  cardFeeCents: number;
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
}

/** Venda nova de verdade: sem teste, troca nem dinheiro todo devolvido. */
export const isSale = (o: ReportOrder) => !isTest(o) && !isExchange(o) && !fullyRefunded(o);

/** Recebe só pedidos pagos (STATUS_PAGOS). Tudo em centavos inteiros. */
export function salesSummary(orders: ReportOrder[]): SalesSummary {
  const real = orders.filter(o => !isTest(o));
  // Pedido com o dinheiro todo devolvido não é venda: sai da contagem, dos
  // mais vendidos e da divisão produtos/frete. Fica só em "Devolvido".
  const valid = real.filter(o => !fullyRefunded(o));
  const sales = orders.filter(isSale);
  // Devoluções parciais descontam da receita.
  const revenue = valid.reduce((s, o) => s + o.totalCents - refundedCents(o), 0);
  const refunded = real.reduce((s, o) => s + refundedCents(o), 0);
  const fullyRefundedCents = real.filter(o => fullyRefunded(o)).reduce((s, o) => s + refundedCents(o), 0);
  let productsCents = 0,
    shippingCents = 0,
    discountCents = 0,
    cardFeeCents = 0;
  for (const o of valid) {
    const p = orderParts(o);
    productsCents += p.produtos;
    shippingCents += p.frete;
    discountCents += p.desconto;
    cardFeeCents += p.taxaCartao;
  }
  const productMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const o of sales) {
    for (const item of o.items) {
      const p = (productMap[item.productId] ??= { name: item.productName, qty: 0, revenue: 0 });
      p.qty += item.quantity;
      p.revenue += item.unitPrice * item.quantity;
    }
  }
  return {
    revenue,
    refundedCents: refunded,
    fullyRefundedCents,
    orders: sales.length,
    avgTicket: sales.length ? Math.round(revenue / sales.length) : 0,
    productsCents,
    shippingCents,
    discountCents,
    cardFeeCents,
    topProducts: Object.values(productMap)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10),
  };
}

/**
 * Célula de CSV para o Excel brasileiro (separador ";"). Texto que começa
 * com = + - @ (ou tab/CR) vira fórmula ao abrir a planilha: ganha um
 * apóstrofo na frente e fica como texto.
 */
export function csvCell(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Início dos "últimos N dias": meia-noite de Brasília de N-1 dias atrás
 * (hoje conta como um dos dias), em ISO UTC. Antes a
 * janela corria a partir da hora do aparelho: o primeiro dia entrava pela
 * metade e um celular fora do fuso cortava em outra hora.
 */
export function periodStartBr(days: number, now: Date = new Date()): string {
  return dayStartBr(new Date(now.getTime() - (days - 1) * 86_400_000));
}

export type ReportPeriod = 'mes' | 'mesPassado' | '7d' | '30d' | '90d';

const DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };

/**
 * Janela do relatório em ISO UTC, no calendário de Brasília. "Este mês" vai
 * do dia 1 até agora (igual ao "no mês" do Início); "Mês passado" fecha no
 * dia 1 deste mês (`fim` exclusivo). Os outros são os últimos N dias.
 */
export function periodRangeBr(period: ReportPeriod, now: Date = new Date()): { inicio: string; fim?: string } {
  if (period === 'mes') return { inicio: monthStartBr(now) };
  if (period === 'mesPassado') {
    const end = monthStartBr(now);
    return { inicio: monthStartBr(new Date(Date.parse(end) - 86_400_000)), fim: end };
  }
  return { inicio: periodStartBr(DAYS[period], now) };
}

/** Nome do mês do período em Brasília ("dezembro"), para os textos da tela. */
export function monthNameBr(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { month: 'long', timeZone: TIME_ZONE });
}

/**
 * Números do Início: vendas de hoje e do mês no horário de Brasília, pelo
 * dia do pagamento. `agora` vem do dia guardado na tela, que vira à
 * meia-noite: antes o corte era o da hora em que a página abriu, e o
 * painel aberto de um dia para o outro seguia mostrando as vendas de
 * ontem em "hoje" e as do mês passado em "no mês".
 */
export function salesTodayAndMonth<T extends ReportOrder & { createdAt?: unknown }>(
  paid: T[],
  now: Date = new Date(),
): { hoje: SalesSummary; mes: SalesSummary } {
  const monthStart = Date.parse(monthStartBr(now));
  const dayStart = Date.parse(dayStartBr(now));
  const ofMonth = paid.filter(o => saleMs(o) >= monthStart);
  return { mes: salesSummary(ofMonth), hoje: salesSummary(ofMonth.filter(o => saleMs(o) >= dayStart)) };
}
