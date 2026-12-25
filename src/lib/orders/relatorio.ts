import { refundedCents } from '@/lib/orders/refunded';
import { inicioDoDiaBr, inicioDoMesBr } from '@/lib/utils/format';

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
export interface PedidoRelatorio {
  items: Item[];
  totalCents: number;
  discountCents?: number;
  payment?: unknown;
  troca?: unknown;
}

export const ehTeste = (o: { payment?: unknown }) =>
  !!(o.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;

export const ehTroca = (o: object) => !!(o as { troca?: unknown }).troca;

/** Status de pedido pago (venda). Cancelado e PIX vencido ficam de fora. */
export const STATUS_PAGOS = ['paid', 'preparing', 'shipped', 'delivered'] as const;

/**
 * Dinheiro todo devolvido: estorno total feito ou devoluções parciais que
 * somam o pedido inteiro. O pedido pode continuar "pago" ou "entregue"
 * (devolução depois da entrega), mas não é mais venda.
 */
export function estornadoInteiro(o: { totalCents: number; payment?: unknown }): boolean {
  if ((o.payment as { refundStatus?: string } | undefined)?.refundStatus === 'done') return true;
  return o.totalCents > 0 && refundedCents(o) >= o.totalCents;
}

/**
 * Momento da venda em ms: o pagamento (payment.paidAt, Timestamp do
 * Firestore). Pedido sem paidAt cai no createdAt (string ISO).
 */
export function msDaVenda(o: { payment?: unknown; createdAt?: unknown }): number {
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

const produtosDe = (o: PedidoRelatorio) => o.items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);

/** Taxa do cartão repassada ao cliente (gravada no pedido desde a criação). */
const taxaCartaoDe = (o: PedidoRelatorio) => {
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
export function partesDoPedido(o: PedidoRelatorio): {
  produtos: number;
  frete: number;
  desconto: number;
  taxaCartao: number;
} {
  const desconto = o.discountCents ?? 0;
  const resto = Math.max(0, o.totalCents - produtosDe(o) + desconto);
  if (ehTroca(o)) {
    const freteTroca = Math.min(resto, o.totalCents);
    return { produtos: o.totalCents - freteTroca, frete: freteTroca, desconto: 0, taxaCartao: 0 };
  }
  const taxaCartao = Math.min(taxaCartaoDe(o), resto);
  return { produtos: produtosDe(o), frete: resto - taxaCartao, desconto, taxaCartao };
}

export interface ResumoVendas {
  revenue: number;
  orders: number;
  avgTicket: number;
  refundedCents: number;
  productsCents: number;
  shippingCents: number;
  discountCents: number;
  cardFeeCents: number;
  topProducts: Array<{ name: string; qty: number; revenue: number }>;
}

/** Venda nova de verdade: sem teste, troca nem dinheiro todo devolvido. */
export const ehVenda = (o: PedidoRelatorio) => !ehTeste(o) && !ehTroca(o) && !estornadoInteiro(o);

/** Recebe só pedidos pagos (STATUS_PAGOS). Tudo em centavos inteiros. */
export function resumoVendas(pedidos: PedidoRelatorio[]): ResumoVendas {
  const reais = pedidos.filter(o => !ehTeste(o));
  // Pedido com o dinheiro todo devolvido não é venda: sai da contagem, dos
  // mais vendidos e da divisão produtos/frete. Fica só em "Devolvido".
  const valendo = reais.filter(o => !estornadoInteiro(o));
  const vendas = pedidos.filter(ehVenda);
  // Devoluções parciais descontam da receita.
  const revenue = valendo.reduce((s, o) => s + o.totalCents - refundedCents(o), 0);
  const refunded = reais.reduce((s, o) => s + refundedCents(o), 0);
  let productsCents = 0,
    shippingCents = 0,
    discountCents = 0,
    cardFeeCents = 0;
  for (const o of valendo) {
    const p = partesDoPedido(o);
    productsCents += p.produtos;
    shippingCents += p.frete;
    discountCents += p.desconto;
    cardFeeCents += p.taxaCartao;
  }
  const productMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const o of vendas) {
    for (const item of o.items) {
      const p = (productMap[item.productId] ??= { name: item.productName, qty: 0, revenue: 0 });
      p.qty += item.quantity;
      p.revenue += item.unitPrice * item.quantity;
    }
  }
  return {
    revenue,
    refundedCents: refunded,
    orders: vendas.length,
    avgTicket: vendas.length ? Math.round(revenue / vendas.length) : 0,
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
export function inicioDoPeriodoBr(dias: number, agora: Date = new Date()): string {
  return inicioDoDiaBr(new Date(agora.getTime() - (dias - 1) * 86_400_000));
}

export type PeriodoRelatorio = 'mes' | 'mesPassado' | '7d' | '30d' | '90d';

const DIAS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90 };

/**
 * Janela do relatório em ISO UTC, no calendário de Brasília. "Este mês" vai
 * do dia 1 até agora (igual ao "no mês" do Início); "Mês passado" fecha no
 * dia 1 deste mês (`fim` exclusivo). Os outros são os últimos N dias.
 */
export function intervaloDoPeriodoBr(
  periodo: PeriodoRelatorio,
  agora: Date = new Date(),
): { inicio: string; fim?: string } {
  if (periodo === 'mes') return { inicio: inicioDoMesBr(agora) };
  if (periodo === 'mesPassado') {
    const fim = inicioDoMesBr(agora);
    return { inicio: inicioDoMesBr(new Date(Date.parse(fim) - 86_400_000)), fim };
  }
  return { inicio: inicioDoPeriodoBr(DIAS[periodo], agora) };
}

/** Nome do mês do período em Brasília ("dezembro"), para os textos da tela. */
export function nomeDoMesBr(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'America/Sao_Paulo' });
}

/**
 * Números do Início: vendas de hoje e do mês no horário de Brasília, pelo
 * dia do pagamento. `agora` vem do dia guardado na tela, que vira à
 * meia-noite: antes o corte era o da hora em que a página abriu, e o
 * painel aberto de um dia para o outro seguia mostrando as vendas de
 * ontem em "hoje" e as do mês passado em "no mês".
 */
export function vendasHojeEMes<T extends PedidoRelatorio & { createdAt?: unknown }>(
  pagos: T[],
  agora: Date = new Date(),
): { hoje: ResumoVendas; mes: ResumoVendas } {
  const mesStart = Date.parse(inicioDoMesBr(agora));
  const diaStart = Date.parse(inicioDoDiaBr(agora));
  const doMes = pagos.filter(o => msDaVenda(o) >= mesStart);
  return { mes: resumoVendas(doMes), hoje: resumoVendas(doMes.filter(o => msDaVenda(o) >= diaStart)) };
}
