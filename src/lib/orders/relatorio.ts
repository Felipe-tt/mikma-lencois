import { refundedCents } from '@/lib/orders/refunded';
import { inicioDoDiaBr } from '@/lib/utils/format';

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

type Item = { productId: string; productName: string; unitPrice: number; quantity: number };
export type PedidoRelatorio = {
  items: Item[];
  totalCents: number;
  discountCents?: number;
  payment?: unknown;
  troca?: unknown;
};

export const ehTeste = (o: { payment?: unknown }) =>
  !!(o.payment as { abacateSandbox?: boolean } | undefined)?.abacateSandbox;

export const ehTroca = (o: object) => !!(o as { troca?: unknown }).troca;

const produtosDe = (o: PedidoRelatorio) => o.items.reduce((t, i) => t + i.unitPrice * i.quantity, 0);

/** Taxa do cartão repassada ao cliente (gravada no pedido desde a criação). */
const taxaCartaoDe = (o: PedidoRelatorio) => {
  const p = o.payment as { method?: string; cardFeeCents?: unknown } | undefined;
  return p?.method === 'card' && typeof p.cardFeeCents === 'number' && p.cardFeeCents > 0 ? Math.round(p.cardFeeCents) : 0;
};

/**
 * Produtos, frete, taxa do cartão e desconto do pedido, com produtos +
 * frete + taxa - desconto = total. Frete = total - produtos + desconto -
 * taxa: bate mesmo em pedido antigo sem shippingCents gravado. Antes a taxa
 * do cartão entrava como frete ("repassado às transportadoras"). Na troca,
 * só a diferença paga: frete primeiro, o resto como produto, sem desconto.
 */
export function partesDoPedido(o: PedidoRelatorio): { produtos: number; frete: number; desconto: number; taxaCartao: number } {
  const desconto = o.discountCents ?? 0;
  const resto = Math.max(0, o.totalCents - produtosDe(o) + desconto);
  if (ehTroca(o)) {
    const freteTroca = Math.min(resto, o.totalCents);
    return { produtos: o.totalCents - freteTroca, frete: freteTroca, desconto: 0, taxaCartao: 0 };
  }
  const taxaCartao = Math.min(taxaCartaoDe(o), resto);
  return { produtos: produtosDe(o), frete: resto - taxaCartao, desconto, taxaCartao };
}

export type ResumoVendas = {
  revenue: number; orders: number; avgTicket: number; refundedCents: number;
  productsCents: number; shippingCents: number; discountCents: number; cardFeeCents: number;
  topProducts: { name: string; qty: number; revenue: number }[];
};

/** Recebe só pedidos pagos (paid, preparing, shipped, delivered). Tudo em centavos inteiros. */
export function resumoVendas(pedidos: PedidoRelatorio[]): ResumoVendas {
  const reais = pedidos.filter(o => !ehTeste(o));
  const vendas = reais.filter(o => !ehTroca(o));
  // Devoluções estornadas não contam como venda.
  const revenue = reais.reduce((s, o) => s + o.totalCents - refundedCents(o), 0);
  const refunded = reais.reduce((s, o) => s + refundedCents(o), 0);
  let productsCents = 0, shippingCents = 0, discountCents = 0, cardFeeCents = 0;
  for (const o of reais) {
    const p = partesDoPedido(o);
    productsCents += p.produtos;
    shippingCents += p.frete;
    discountCents += p.desconto;
    cardFeeCents += p.taxaCartao;
  }
  const productMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  for (const o of vendas) {
    for (const item of o.items) {
      const p = productMap[item.productId] ??= { name: item.productName, qty: 0, revenue: 0 };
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
    topProducts: Object.values(productMap).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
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
 * (hoje conta como um dos dias), em ISO UTC como o createdAt. Antes a
 * janela corria a partir da hora do aparelho: o primeiro dia entrava pela
 * metade e um celular fora do fuso cortava em outra hora.
 */
export function inicioDoPeriodoBr(dias: number, agora: Date = new Date()): string {
  return inicioDoDiaBr(new Date(agora.getTime() - (dias - 1) * 86_400_000));
}
