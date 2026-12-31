import { variantLabel } from '@/lib/catalog/variantLabel';
import type { OrderItem } from '@/types';

/** Troca ou devolução: quantas de cada peça voltam. */
export function PiecesField({
  pieces,
  remainingQty,
  qty,
  setQty,
}: {
  pieces: OrderItem[];
  remainingQty: (sku: string, bought: number) => number;
  qty: Record<string, number>;
  setQty: (update: (q: Record<string, number>) => Record<string, number>) => void;
}) {
  return (
    <fieldset data-campo="pecas" className="flex flex-col gap-2">
      <legend className="mb-1 text-[12px] font-semibold text-mid">Quais peças?</legend>
      {pieces.map(i => {
        const max = remainingQty(i.sku, i.quantity);
        const label = variantLabel(i.variant);
        return (
          <label key={i.sku} className="flex items-center justify-between gap-3 text-[13px] text-ink">
            <span className="min-w-0">
              {i.productName}
              <span className="block text-[12px] text-faint">{label}</span>
            </span>
            <select
              value={Math.min(qty[i.sku] ?? 0, max)}
              onChange={e => setQty(q => ({ ...q, [i.sku]: Number(e.target.value) }))}
              aria-label={`Quantidade de ${i.productName}, ${label}`}
              className="border border-mist bg-paper h-11 shrink-0 rounded-lg px-2 text-[13px]"
            >
              {Array.from({ length: max + 1 }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </fieldset>
  );
}
