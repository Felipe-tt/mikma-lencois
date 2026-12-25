'use client';
import { Checkbox } from '@/components/ui/Checkbox';
import { CATEGORIES, SIZE_LABEL } from '@/lib/catalog/productOptions';

// Filtros por categoria e tamanho da lista de produtos do painel.

const sizeChipLabel = (s: string) => (s === 'unico' ? 'Fronha' : (SIZE_LABEL[s] ?? s));

const chip = (on: boolean) =>
  `border min-h-11 rounded-full px-3.5 text-[15px] sm:text-[12.5px] font-semibold whitespace-nowrap transition-colors ${on ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:bg-warm'}`;

export function ProductFilters({
  cat,
  setCat,
  size,
  setSize,
  sizesInUse,
  filteredCount,
  allFilteredSelected,
  toggleAllFiltered,
  hasFilter,
}: {
  cat: string;
  setCat: (v: string) => void;
  size: string;
  setSize: (v: string) => void;
  sizesInUse: string[];
  filteredCount: number;
  allFilteredSelected: boolean;
  toggleAllFiltered: () => void;
  hasFilter: boolean;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2">
      <div
        className="-mx-1 scrollbar-none flex gap-1.5 overflow-x-auto px-1"
        role="group"
        aria-label="Filtrar por categoria"
      >
        <button type="button" aria-pressed={!cat} onClick={() => setCat('')} className={chip(!cat)}>
          Todas
        </button>
        {CATEGORIES.map(c => (
          <button
            key={c}
            type="button"
            aria-pressed={cat === c}
            onClick={() => setCat(cat === c ? '' : c)}
            className={chip(cat === c)}
          >
            {c}
          </button>
        ))}
      </div>
      {sizesInUse.length > 1 && (
        <div
          className="-mx-1 scrollbar-none flex gap-1.5 overflow-x-auto px-1"
          role="group"
          aria-label="Filtrar por tamanho"
        >
          <button type="button" aria-pressed={!size} onClick={() => setSize('')} className={chip(!size)}>
            Todos os tamanhos
          </button>
          {sizesInUse.map(s => (
            <button
              key={s}
              type="button"
              aria-pressed={size === s}
              onClick={() => setSize(size === s ? '' : s)}
              className={chip(size === s)}
            >
              {sizeChipLabel(s)}
            </button>
          ))}
        </div>
      )}
      {filteredCount > 0 && (
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-mid sm:text-[12.5px]">
          <Checkbox checked={allFilteredSelected} onChange={toggleAllFiltered} />
          {allFilteredSelected ? 'Desmarcar' : 'Selecionar'} {hasFilter ? 'os filtrados' : 'todos'} ({filteredCount})
        </label>
      )}
    </div>
  );
}
