import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import type { PackageLine } from '@/lib/shipping/packageContents';

// Medida do lençol (largura x comprimento) de cada tamanho, da tabela da
// embalagem nas Configurações; sem ela, a medida padrão do cartão.
const DEFAULT_DIMS: Record<string, [number, number]> = {
  berco: [70, 130],
  solteiro: [88, 188],
  casal: [138, 188],
  queen: [158, 198],
  king: [193, 198],
};
export function sizeDims(key: string, lines: PackageLine[]): [number, number] {
  const label = (SIZE_LABEL[key] ?? key).toLowerCase();
  const line = lines.find(l => l.size.toLowerCase() === label);
  const sheet = line?.pieces.find(p => p.kind === 'lencol');
  if (sheet?.dims.l && sheet.dims.c) return [sheet.dims.l, sheet.dims.c];
  return DEFAULT_DIMS[key] ?? [138, 188];
}
