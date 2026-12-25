import { parseBRL } from '@/lib/shared/parseBRL';
import type { CouponType } from '@/types';

/**
 * Lê o valor digitado no cupom ("10,5", "10.5", "R$ 20", "15%"). O campo
 * era type="number": no teclado brasileiro do celular a vírgula some ou o
 * navegador entrega o campo vazio, e "10,5" virava "Digite um valor maior
 * que zero". Devolve NaN quando não dá para ler; vazio também é NaN.
 */
export function parseCouponAmount(text: string): number {
  return parseBRL(text.replace(/%/g, ''));
}

/** Valor do campo em reais/porcentagem para o texto do campo ("10,50" ou "10,5"). */
export function formatCouponAmount(value: number, type: CouponType): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: type === 'fixed' && !Number.isInteger(value) ? 2 : 0,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
}

/** Ao sair do campo: arruma o que deu para ler ("10.5" vira "10,50" em R$); o resto fica como está. */
export function tidyCouponAmount(text: string, type: CouponType): string {
  const n = parseCouponAmount(text);
  return Number.isFinite(n) && n > 0 ? formatCouponAmount(n, type) : text;
}

/** Como o cupom é salvo: porcentagem como número (10.5), valor fixo em centavos (1050). */
export function couponValueToSave(value: number, type: CouponType): number {
  return type === 'fixed' ? Math.round(value * 100) : value;
}
