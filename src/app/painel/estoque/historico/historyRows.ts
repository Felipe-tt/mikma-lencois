import { plural } from '@/lib/shared/plural';

/** O mínimo de uma linha do histórico que a lista e os totais usam. */
export interface HistoryLine {
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string;
  date: string;
  saleId?: string;
}

export type HistoryRow<M extends HistoryLine> =
  { kind: 'sale'; saleId: string; date: string; lines: M[] } | { kind: 'single'; m: M };

/**
 * Linhas com o mesmo `saleId` viram um cartão só. O `saleId` não é só de
 * venda: a entrada com etiqueta (`lote-...`), o "desfeito" da saída bipada
 * (`desfeito-...`) e a nova venda do balcão (que mistura venda e reposição)
 * também agrupam por ele.
 */
export function groupHistoryRows<M extends HistoryLine>(movements: M[]): Array<HistoryRow<M>> {
  const rows: Array<HistoryRow<M>> = [];
  const seen = new Set<string>();
  for (const m of movements) {
    if (!m.saleId) {
      rows.push({ kind: 'single', m });
      continue;
    }
    if (seen.has(m.saleId)) continue;
    seen.add(m.saleId);
    rows.push({ kind: 'sale', saleId: m.saleId, date: m.date, lines: movements.filter(x => x.saleId === m.saleId) });
  }
  return rows;
}

/** Sinal de cada linha: o cartão agrupado mostrava "−" até numa entrada. */
export function movementSign(type: HistoryLine['type']): string {
  if (type === 'out') return '−';
  return type === 'adjust' ? '±' : '+';
}

/** Título do cartão agrupado, de acordo com o que as linhas são de fato. */
export function groupTitle(lines: HistoryLine[]): string {
  const n = plural(lines.length, 'item', 'itens');
  const reason = lines[0]?.reason ?? '';
  const sameReason = lines.every(l => l.reason === reason);
  if (sameReason && reason) {
    const allOut = lines.every(l => l.type === 'out');
    return allOut && reason.startsWith('Venda') ? `Venda com ${n}` : `${reason} (${n})`;
  }
  const hasOut = lines.some(l => l.type === 'out');
  const hasIn = lines.some(l => l.type === 'in');
  if (hasOut && hasIn) return `Venda e reposição com ${n}`;
  return `Movimentação com ${n}`;
}

/**
 * Peças que saíram e entraram nas linhas listadas. 'adjust' é correção de
 * reserva (auditoria), não peça entrando nem saindo, e não conta.
 */
export function historyTotals(movements: HistoryLine[]): { out: number; inn: number } {
  let out = 0;
  let inn = 0;
  for (const m of movements) {
    if (m.type === 'out') out += m.quantity;
    else if (m.type === 'in') inn += m.quantity;
  }
  return { out, inn };
}
