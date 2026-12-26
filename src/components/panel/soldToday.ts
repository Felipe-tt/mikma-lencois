import { EXIT_REASON_LABEL } from '@/lib/inventory/pieceCodes';
import type { MovementLog } from '@/types';

/** Saídas que não são venda: contagem, correção, defeito, brinde, perda. */
const NOT_SALE = new Set([
  'Contagem geral do estoque',
  'Correção manual de contagem',
  EXIT_REASON_LABEL.defeito,
  EXIT_REASON_LABEL.brinde,
  EXIT_REASON_LABEL.perdida,
]);

/**
 * Peças vendidas hoje, pelo histórico. Antes somava toda saída do dia: uma
 * venda desfeita continuava contada, e a contagem, a correção e a peça
 * estragada que baixavam o número entravam como venda.
 */
export function soldToday(histories: Array<MovementLog[] | undefined>, now = new Date()): number {
  const today = now.toDateString();
  let total = 0;
  for (const logs of histories) {
    for (const l of logs ?? []) {
      if (new Date(l.date).toDateString() !== today) continue;
      const undone = l.reason.startsWith('Desfeito: ');
      if (l.type === 'out' && !undone && !NOT_SALE.has(l.reason) && !l.reason.startsWith('Estragou ou sumiu')) {
        total += l.quantity;
      } else if (l.type === 'in' && undone && l.reason.startsWith('Desfeito: Venda')) total -= l.quantity;
    }
  }
  return Math.max(0, total);
}
