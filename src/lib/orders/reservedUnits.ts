/**
 * Teto de peças reservadas em pedidos aguardando pagamento, por cliente
 * (conta e CPF). Cada pedido pendente segura o estoque até pagar ou vencer
 * (48h no cartão): sem teto, uma conta com 3 pedidos de 40 linhas travava a
 * loja inteira sem pagar. Sem imports de servidor: o carrinho e o checkout
 * usam as mesmas contas para avisar antes da compra (CDC, art. 6º, III).
 */

/** Padrão do painel (settings.maxReservedUnitsPerCustomer). */
export const DEFAULT_MAX_RESERVED_UNITS = 30;

/** Maior teto aceito no painel: 40 linhas de 50 peças, o maior pedido possível. */
export const MAX_RESERVED_UNITS_CAP = 2000;

/** A partir de quantas peças antes do teto o carrinho já avisa. */
const NEAR_MARGIN = 6;

/** Teto salvo no painel; vazio, zero ou inválido volta para o padrão. */
export function maxReservedUnits(saved: unknown): number {
  const n = Number(saved);
  return Number.isInteger(n) && n >= 1 && n <= MAX_RESERVED_UNITS_CAP ? n : DEFAULT_MAX_RESERVED_UNITS;
}

/** Peças de um pedido ou carrinho (soma das quantidades). */
export function unitsOf(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  return items.reduce((n: number, i) => {
    const q = Number((i as { quantity?: unknown } | null)?.quantity);
    return n + (Number.isFinite(q) && q > 0 ? q : 0);
  }, 0);
}

/** Carrinho perto do teto (ou acima): hora de avisar. */
export function nearReservedLimit(units: number, limit: number): boolean {
  return units > 0 && units >= Math.max(1, limit - NEAR_MARGIN);
}

const pieces = (n: number) => `${n} ${n === 1 ? 'peça' : 'peças'}`;

/**
 * Recusa do servidor: diz o teto e o que fazer. otherAccountUnits: peças
 * em pedidos de outras contas com o mesmo CPF. Aí não é "você já tem", e
 * nada de números: não diz quanto outra conta reservou.
 */
export function reservedUnitsMessage(
  limit: number,
  pendingUnits: number,
  newUnits: number,
  otherAccountUnits = 0,
): string {
  const rule = `Para manter as peças disponíveis para todos, cada cliente pode ter até ${pieces(limit)} reservadas em pedidos aguardando pagamento.`;
  if (otherAccountUnits > 0) {
    return (
      `${rule} Já há pedidos aguardando pagamento ligados a este cadastro, e este pedido tem ${pieces(newUnits)}. ` +
      'Se algum pedido pendente for seu, pague ou cancele em Meus pedidos. Se não reconhece, fale com a gente pelo WhatsApp.'
    );
  }
  if (pendingUnits <= 0) {
    return `${rule} Este pedido tem ${pieces(newUnits)}. Diminua as quantidades ou, para uma compra maior, fale com a gente pelo WhatsApp.`;
  }
  return (
    `${rule} Você já tem ${pieces(pendingUnits)} em pedidos não pagos, e este pedido tem ${pieces(newUnits)}. ` +
    'Pague ou cancele o pedido pendente em Meus pedidos para continuar. Para uma compra maior, fale com a gente pelo WhatsApp.'
  );
}

/** Código da recusa na resposta da API. */
export const RESERVED_UNITS_CODE = 'RESERVED_UNITS_LIMIT';
