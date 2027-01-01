/** Limites dos campos (os mesmos de lib/catalog/catalogDraft.ts), na língua de quem digita. */
export const FIELD_RULES: Record<string, string> = {
  name: 'Nome vai até 200 letras.',
  description: 'Descrição vai até 2000 letras.',
  colorName: 'Nome da cor vai até 64 letras.',
  pieceCount: 'Peças vai de 1 a 20.',
  weightKg: 'Peso vai até 200 kg.',
  priceBRL: 'Preço vai até R$ 100.000,00.',
};
const MAX_ROWS = 500;

interface Row {
  name: string;
  description?: string;
  colorName?: string;
  pieceCount: number | null;
  weightKg: number | null;
  priceBRL: number | null;
}

const outside = (n: number | null, min: number, max: number) => n != null && !Number.isNaN(n) && (n < min || n > max);

/** Uma linha ruim recusava a planilha inteira com "Erro (status 400)": diz qual e por quê. */
export function batchProblem(rows: Row[]): string | null {
  if (rows.length > MAX_ROWS) return `São ${rows.length} linhas e cabem ${MAX_ROWS} por vez. Divida a planilha.`;
  for (const r of rows) {
    let field = '';
    if (r.name.length > 200) field = 'name';
    else if ((r.description?.length ?? 0) > 2000) field = 'description';
    else if ((r.colorName?.length ?? 0) > 64) field = 'colorName';
    else if (outside(r.pieceCount, 1, 20)) field = 'pieceCount';
    else if (outside(r.weightKg, 0, 200)) field = 'weightKg';
    else if (outside(r.priceBRL, 0, 100_000)) field = 'priceBRL';
    if (field) return `${r.name.slice(0, 60)}: ${FIELD_RULES[field]}`;
  }
  return null;
}
