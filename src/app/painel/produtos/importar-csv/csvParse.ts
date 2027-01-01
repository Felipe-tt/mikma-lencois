import { FABRICS } from '@/lib/catalog/productOptions';
import { priceInputFromText } from '@/lib/shared/parseBRL';

/**
 * Texto do arquivo. "Salvar como CSV" do Excel grava no padrão do Windows, não
 * em UTF-8: lido como UTF-8, "Lençol" quebrava e "Preço" não era reconhecido.
 */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// ── Tipos ────────────────────────────────────────────────────────────────
export interface DraftImage {
  url: string;
  path: string;
}

export interface StagingItem {
  localId: string;
  name: string;
  description: string;
  category: string;
  size: string;
  fabric: string;
  colorName: string;
  colorHex: string;
  priceInput: string;
  weightInput: string;
  pieceCountInput: string;
  sourceRaw: string;
}

export interface SavedDraft {
  id: string;
  name: string;
  description: string;
  category: string;
  size: string;
  fabric: string;
  colorName: string;
  colorHex: string;
  priceBRL: number | null;
  weightKg: number | null;
  pieceCount: number | null;
  images: DraftImage[];
  sourceRaw: string;
  status: 'draft' | 'published';
  publishedProductId?: string;
}

// Fronha não tem tamanho de cama, é peça única, então escondemos o select
// de tamanho pra essa categoria (o publish já força 'unico' por trás).
export function isSizelessCategory(category: string): boolean {
  return category.trim().toLowerCase() === 'fronhas';
}

// ── CSV genérico: aceita praticamente qualquer cabeçalho, pareando por
// aliases em vez de exigir um formato fixo (cada catálogo de fornecedor/
// planilha exporta com nomes de coluna diferentes). ──────────────────────
const HEADER_ALIASES: Record<string, string[]> = {
  name: ['nome', 'name', 'produto', 'título', 'titulo', 'title', 'item'],
  category: ['categoria', 'category'],
  size: ['tamanho', 'size'],
  color: ['cor', 'cor_variante', 'color', 'variante', 'variação', 'variacao'],
  price: ['preco_brl', 'preço', 'preco', 'price', 'valor', 'preço_brl'],
  description: ['observacao', 'observação', 'descricao', 'descrição', 'description', 'desc', 'obs'],
  fabric: ['tecido', 'fabric', 'material'],
  weight: ['peso', 'peso_kg', 'weight', 'weightkg'],
  pieces: ['pecas', 'peças', 'qtd_pecas', 'quantidade_pecas', 'pieces', 'piececount'],
};

function findColumn(headers: string[], aliases: string[]): string | null {
  const normalized = headers.map(h => h.trim().toLowerCase());
  for (const alias of aliases) {
    const idx = normalized.indexOf(alias);
    if (idx !== -1) return headers[idx];
  }
  return null;
}

/**
 * Peso do CSV no formato brasileiro ("0,275", "1.5"): com vírgula, o ponto
 * é milhar. Devolve NaN se não houver número. Preço usa priceInputFromText.
 */
function readDecimalBR(raw: string | undefined): number {
  const cleaned = (raw ?? '').replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return NaN;
  if (!cleaned.includes(',')) return parseFloat(cleaned);
  return parseFloat(cleaned.includes('.') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(',', '.'));
}

// Peso em kg precisa de até 3 casas decimais (ex.: 0,275 kg = 275 g), sem
// as 2 casas fixas do preço, que arredondariam 0,275 para 0,28.
function parseWeightBR(raw: string | undefined): string {
  const value = readDecimalBR(raw);
  return Number.isFinite(value) && value > 0 ? String(value).replace('.', ',') : '';
}

/** Tenta adivinhar o tamanho (enum da loja) a partir de um texto livre do CSV. */
function guessSize(raw: string): string {
  const low = raw.toLowerCase();
  if (low.includes('berço') || low.includes('berco')) return 'berco';
  if (low.includes('king')) return 'king';
  if (low.includes('queen')) return 'queen';
  if (low.includes('casal')) return 'casal';
  if (low.includes('solteiro')) return 'solteiro';
  return '';
}

/** Tenta adivinhar a quantidade de peças a partir de texto tipo "3pçs", "2 pçs". */
function guessPieceCount(raw: string): string {
  const m = raw.match(/(\d+)\s*p[çc]s/i);
  return m ? m[1] : '';
}

let localIdCounter = 0;
function nextLocalId() {
  localIdCounter += 1;
  return `staging-${Date.now()}-${localIdCounter}`;
}

// O papaparse só baixa quando alguém escolhe um arquivo.
export async function parseGenericCsv(csvText: string): Promise<{ items: StagingItem[]; skipped: number }> {
  const { default: Papa } = await import('papaparse');
  const parsed = Papa.parse<Record<string, string>>(csvText, { header: true, skipEmptyLines: true });
  const headers = parsed.meta.fields ?? [];
  const nameCol = findColumn(headers, HEADER_ALIASES.name) ?? findColumn(headers, HEADER_ALIASES.category);
  const categoryCol = findColumn(headers, HEADER_ALIASES.category);
  const sizeCol = findColumn(headers, HEADER_ALIASES.size);
  const colorCol = findColumn(headers, HEADER_ALIASES.color);
  const priceCol = findColumn(headers, HEADER_ALIASES.price);
  const descCol = findColumn(headers, HEADER_ALIASES.description);
  const fabricCol = findColumn(headers, HEADER_ALIASES.fabric);
  const weightCol = findColumn(headers, HEADER_ALIASES.weight);
  const piecesCol = findColumn(headers, HEADER_ALIASES.pieces);

  if (!nameCol) {
    throw new Error(
      'Não achamos a coluna com o nome do produto. Confira se a primeira linha da planilha tem os títulos das colunas.',
    );
  }

  let skipped = 0;
  const items: StagingItem[] = [];
  parsed.data.forEach(row => {
    const rawName = nameCol ? (row[nameCol] ?? '').trim() : '';
    if (!rawName) {
      skipped++;
      return;
    }

    const rawSize = sizeCol ? (row[sizeCol] ?? '') : '';
    const sizeGuess = guessSize(rawSize) || guessSize(rawName);

    items.push({
      localId: nextLocalId(),
      name: rawName,
      description: descCol ? (row[descCol] ?? '').trim() : '',
      category: categoryCol ? (row[categoryCol] ?? '').trim() : '',
      size: sizeGuess,
      // Sem coluna de tecido: malha, o único tecido da loja.
      fabric: (fabricCol ? (row[fabricCol] ?? '').trim() : '') || FABRICS[0],
      colorName: colorCol ? (row[colorCol] ?? '').trim() : '',
      colorHex: '',
      priceInput: priceCol ? priceInputFromText(row[priceCol]) : '',
      weightInput: weightCol ? parseWeightBR(row[weightCol]) : '',
      pieceCountInput: (piecesCol ? (row[piecesCol] ?? '').trim() : '') || guessPieceCount(rawName),
      // Só para conferência; o servidor guarda até 1000 letras.
      sourceRaw: JSON.stringify(row).slice(0, 1000),
    });
  });

  return { items, skipped };
}
