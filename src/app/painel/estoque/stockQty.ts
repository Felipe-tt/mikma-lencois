// O número digitado no formulário de um item do estoque: o que falta nele
// e quando pedir para conferir antes de salvar.

export type StockActionKind = 'venda' | 'entrada' | 'perda' | 'correcao';

/** A partir daqui o número pede uma conferência (100 no lugar de 10). */
const BIG_JUMP = 20;

/** Campo vazio, com vírgula ou zero onde não pode: diz o que fazer. */
export function qtyProblem(raw: string, kind: StockActionKind): string | null {
  const text = raw.trim();
  if (text === '') return kind === 'correcao' ? 'Digite quantas peças tem agora.' : 'Digite quantas peças.';
  if (!/^\d+$/.test(text)) return 'Use só números inteiros, sem vírgula.';
  if (kind !== 'correcao' && Number(text) === 0) return 'Digite pelo menos 1.';
  return null;
}

/**
 * Mudança grande que vale conferir: na venda, chegada e perda, o próprio
 * número; na correção, a diferença para o que o sistema tinha.
 */
export function isBigJump(kind: StockActionKind, qty: number, current: number): boolean {
  return kind === 'correcao' ? Math.abs(qty - current) >= BIG_JUMP : qty >= BIG_JUMP;
}

/** Do número contado na prateleira, quantas o site pode vender (as já vendidas saem da conta). */
export function freeFromShelf(shelf: number, sold = 0): number {
  return Math.max(0, shelf - sold);
}
