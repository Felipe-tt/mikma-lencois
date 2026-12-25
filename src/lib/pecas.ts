/**
 * Peças etiquetadas: cada peça física do estoque tem um código único,
 * impresso num QR na embalagem (etiqueta 50 x 30 mm da NIIMBOT B1). O
 * código vale para a vida da peça: entrada, saída no balcão, pedido do site
 * e inventário por varredura.
 *
 * Coleção `pecas/{codigo}`. Só o servidor grava (rotas /api/painel/pecas):
 * cada mudança de status anda junto com o `inventory` numa transação, então
 * a etiqueta e o número do estoque nunca se desencontram.
 */

/** Alfabeto de Crockford: sem I, L, O e U, que se confundem lendo a etiqueta. */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODIGO_TAMANHO = 8;
/** Prefixo dentro do QR: separa as etiquetas da loja de qualquer outro QR. */
export const QR_PREFIXO = 'MKP:';

export type StatusPeca = 'estoque' | 'pedido' | 'saida';
export type MotivoSaida = 'balcao' | 'defeito' | 'brinde' | 'perdida';

export const MOTIVO_SAIDA_LABEL: Record<MotivoSaida, string> = {
  balcao: 'Venda presencial (loja física)',
  defeito: 'Peça com defeito',
  brinde: 'Brinde',
  perdida: 'Não encontrada no inventário',
};

export interface Peca {
  codigo: string;
  sku: string;
  productId: string;
  /** Nome e variação na hora da entrada, para a etiqueta e o leitor. */
  produto: string;
  variacao: string;
  status: StatusPeca;
  entrada: { em: string; por: string; lote: string; existente: boolean };
  /** semBaixa: perdida que não desceu o número do estoque (ver marcarPerdidas). */
  saida?: { motivo: MotivoSaida; em: string; por: string; semBaixa?: boolean };
  pedido?: { orderId: string; em: string; por: string };
}

export function novoCodigo(random: (n: number) => Uint8Array = n => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(CODIGO_TAMANHO);
  let out = '';
  for (const b of bytes) out += ALFABETO[b & 31];
  return out;
}

const CODIGO_RE = new RegExp(`^[${ALFABETO}]{${CODIGO_TAMANHO}}$`);

/**
 * Código a partir do que o leitor ou a pessoa digitou: aceita o conteúdo do
 * QR ("MKP:7H3K9QXA"), o código com ou sem hífen ("7H3K-9QXA") e corrige as
 * letras que o alfabeto não usa (O vira 0, I e L viram 1). Nulo se não for
 * uma etiqueta da loja.
 */
export function lerCodigo(texto: string): string | null {
  let s = texto.trim().toUpperCase();
  if (s.startsWith(QR_PREFIXO)) s = s.slice(QR_PREFIXO.length);
  s = s.replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return CODIGO_RE.test(s) ? s : null;
}

/** "7H3K9QXA" para "7H3K-9QXA", mais fácil de ler e falar. */
export function codigoLegivel(codigo: string): string {
  return `${codigo.slice(0, 4)}-${codigo.slice(4)}`;
}

export function conteudoQr(codigo: string): string {
  return QR_PREFIXO + codigo;
}

/**
 * Quanto o número do estoque desce quando o inventário dá `perdidas` peças
 * de uma variação como perdidas. Etiquetas "no estoque" além do que a loja
 * tem (o número mais as peças de pedidos pagos ainda na prateleira) são de
 * peças que já saíram sem bipar, num pedido enviado sem conferir: o número
 * já as descontou, então elas não descontam de novo.
 */
export function baixaDasPerdidas(v: {
  perdidas: number;
  quantidade: number;
  etiquetadas: number;
  pagas: number;
}): number {
  const sobra = Math.max(0, v.etiquetadas - v.quantidade - v.pagas);
  return Math.min(v.quantidade, Math.max(0, v.perdidas - sobra));
}
