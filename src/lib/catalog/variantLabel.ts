import { formatColorName } from '@/lib/catalog/colorNameMatch';
import { hexToColorName } from '@/lib/catalog/colorNames';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';

/**
 * "Casal · Malha · Terracota" em vez de "casal · Malha · #B8622F": o
 * estoque e o histórico mostravam o código cru da variação.
 */
export function variantLabel(variant: { size?: string; fabric?: string; color?: string; colorName?: string }): string {
  const { size, fabric, color, colorName } = variant;
  let colorLabel = color?.startsWith('#') ? hexToColorName(color) : color;
  if (colorName) colorLabel = formatColorName(colorName);
  return [size ? (SIZE_LABEL[size] ?? size) : undefined, fabric, colorLabel].filter(Boolean).join(' · ');
}
