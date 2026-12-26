import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

// Frases do cupom em palavras do dia a dia, usadas no cartão e na prévia do formulário.

/** "31 de dezembro de 2026", no horário de Brasília. */
export function longDate(d: Date): string {
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TIME_ZONE });
}

/** O que o cliente ganha, numa frase: "10% de desconto em pedidos acima de R$ 200,00". */
export function couponOffer(type: 'percent' | 'fixed', value: number, minOrderCents: number): string {
  const off =
    type === 'percent' ? `${value.toLocaleString('pt-BR')}% de desconto` : `${formatCurrency(value)} de desconto`;
  return minOrderCents > 0
    ? `${off} em pedidos acima de ${formatCurrency(minOrderCents)}`
    : `${off} em qualquer pedido`;
}

/** Quantas vezes por cliente, em palavras. */
export function perCustomerText(n: number | null | undefined, firstPurchaseOnly?: boolean): string {
  if (firstPurchaseOnly) return 'só na primeira compra de cada cliente';
  if (!n) return 'sem limite por cliente';
  return n === 1 ? '1 vez por cliente' : `${n} vezes por cliente`;
}
