import { EXIT_REASON_LABEL } from '@/lib/inventory/pieceCodes';
import type { MovementLog } from '@/types';

/** Saídas que não são venda: contagem, correção, defeito, brinde, perda. */
const NOT_SALE = [
  'Contagem geral do estoque',
  'Correção manual de contagem',
  'Estragou ou sumiu',
  'Desfeito: ',
  EXIT_REASON_LABEL.defeito,
  EXIT_REASON_LABEL.brinde,
  EXIT_REASON_LABEL.perdida,
];
const isSale = (reason: string) => !NOT_SALE.some(r => reason.startsWith(r));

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
      if (l.type === 'out' && isSale(l.reason)) total += l.quantity;
      // Desfazer uma saída: só desconta se ela era venda (com ou sem anotação).
      const undone = l.type === 'in' && l.reason.startsWith('Desfeito: ') ? l.reason.slice('Desfeito: '.length) : null;
      if (undone !== null && isSale(undone)) total -= l.quantity;
    }
  }
  return Math.max(0, total);
}
