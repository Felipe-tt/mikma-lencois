import { couponExpired, type CouponExpiry } from '@/lib/payments/orderPricing';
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

/** Por que um cupom ligado não vale mesmo assim; null quando vale. */
export function couponStopped(c: {
  maxUses: number;
  usedCount: number;
  expiresAt?: CouponExpiry;
}): 'expired' | 'soldOut' | null {
  if (c.expiresAt && couponExpired(c.expiresAt)) return 'expired';
  return c.maxUses && (c.usedCount ?? 0) >= c.maxUses ? 'soldOut' : null;
}

/** Frase depois de reativar. Vencido ou esgotado não volta a valer só com o toque. */
export function reactivatedText(code: string, stopped: ReturnType<typeof couponStopped>): string {
  if (stopped === 'expired') return `Cupom ${code} reativado, mas a data já passou. Toque em Mudar e ponha outra data.`;
  if (stopped === 'soldOut') {
    return `Cupom ${code} reativado, mas os usos acabaram. Toque em Mudar e aumente a quantidade.`;
  }
  return `Cupom ${code} reativado. Já vale na loja.`;
}

/** Quantas vezes por cliente, em palavras. */
export function perCustomerText(n: number | null | undefined, firstPurchaseOnly?: boolean): string {
  if (firstPurchaseOnly) return 'só na primeira compra de cada cliente';
  if (!n) return 'sem limite por cliente';
  return n === 1 ? '1 vez por cliente' : `${n} vezes por cliente`;
}
