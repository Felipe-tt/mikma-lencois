import { onlyDigits } from '@/lib/shared/masks';
/**
 * O pedido pendente recente é o mesmo que o cliente está pedindo agora?
 * Usado no reaproveitamento por clique duplo (create-pix e create-checkout).
 * Só o total não basta: trocar a cor por outra de mesmo preço, corrigir o
 * número da casa no mesmo CEP ou trocar o frete por outro de mesmo valor
 * devolvia o pedido antigo, com os itens ou o endereço errados.
 */

interface Line {
  sku?: unknown;
  quantity?: unknown;
  swapSku?: unknown;
}
interface Addr {
  cep?: unknown;
  street?: unknown;
  number?: unknown;
  complement?: unknown;
  neighborhood?: unknown;
  city?: unknown;
  state?: unknown;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function linesKey(items: unknown): string {
  if (!Array.isArray(items)) return '';
  return (items as Line[])
    .map(i => `${str(i?.sku)}|${Number(i?.quantity) || 0}|${str(i?.swapSku)}`)
    .sort()
    .join(';');
}

function addressKey(a: Addr | undefined): string {
  if (!a) return '';
  return [onlyDigits(str(a.cep)), a.street, a.number, a.complement, a.neighborhood, a.city, a.state]
    .map((v, i) => (i === 0 ? v : str(v).toLowerCase().replace(/\s+/g, ' ')))
    .join('|');
}

export function isSameOrderRequest(
  existing: Record<string, unknown>,
  next: { items: Line[]; address: Addr; carrier: string; couponCode: string | null; totalCents: number },
): boolean {
  const selected = existing.selectedShipping as { carrier?: unknown } | undefined;
  return (
    existing.totalCents === next.totalCents &&
    linesKey(existing.items) === linesKey(next.items) &&
    addressKey(existing.address as Addr | undefined) === addressKey(next.address) &&
    str(selected?.carrier) === next.carrier &&
    ((existing.couponCode as string | undefined) ?? null) === next.couponCode
  );
}
