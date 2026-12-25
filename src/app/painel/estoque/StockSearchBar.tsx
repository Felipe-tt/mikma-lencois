import { ShortcutHint } from '@/components/panel/SearchShortcut';
import { IconSearch } from '@/components/ui/Icon';

import type { StockModel } from './stockModel';

// Busca da lista e o filtro de só os baixos.
export function StockSearchBar({ f }: { f: StockModel }) {
  const { items, search, setSearch, searchRef, mode, onlyLow, setOnlyLow, lowCount } = f;
  return (
    <>
      {items.length > 0 && (
        <div className="mb-4 flex items-center gap-3">
          <div className="relative flex-1">
            <IconSearch
              size={14}
              strokeLinejoin="miter"
              className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
            />
            <input
              ref={searchRef}
              type="search"
              placeholder="Buscar produto…"
              aria-label="Buscar produto"
              value={search}
              onChange={e => setSearch(e.target.value)}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="border border-mist bg-paper peer w-full rounded-xl py-2.5 pr-3 pl-9 text-[15px] focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-sm"
            />
            <ShortcutHint />
          </div>
          {mode === 'dia' && lowCount > 0 && (
            <label className="border border-mist bg-paper flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2.5 text-[15px] text-mid select-none sm:text-[12px]">
              <input type="checkbox" checked={onlyLow} onChange={e => setOnlyLow(e.target.checked)} />
              Só acabando ({lowCount})
            </label>
          )}
        </div>
      )}
    </>
  );
}
