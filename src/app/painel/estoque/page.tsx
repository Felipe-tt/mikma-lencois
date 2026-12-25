'use client';

import { PanelErrorState } from '@/components/painel/PanelErrorState';

import { CountList } from './CountList';
import { LowStockAlert } from './LowStockAlert';
import { useStockCount } from './stockCount';
import { StockGroups } from './StockGroups';
import { StockHeader } from './StockHeader';
import { StockListEmpty } from './StockListEmpty';
import type { StockModel } from './stockModel';
import { useStockMovements } from './stockMovements';
import { StockSearchBar } from './StockSearchBar';
import { useStockState } from './stockState';
import { StockToast } from './StockToast';
import { StockViews } from './StockViews';
import { ViewSwitch } from './ViewSwitch';

export default function EstoquePage() {
  const state = useStockState();
  const movements = useStockMovements(state);
  const count = useStockCount({ ...state, ...movements });
  const f: StockModel = { ...state, ...movements, ...count };
  const { loading, loadError, mode, subview, filtered } = state;

  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="skeleton h-[72px] rounded-xl" />
        ))}
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl">
        <PanelErrorState message="Não foi possível carregar o estoque." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <StockHeader f={f} />

      <ViewSwitch f={f} />

      <LowStockAlert f={f} />

      <StockViews f={f} />

      {(mode === 'contagem' || subview === 'lista') && (
        <>
          <StockSearchBar f={f} />

          {filtered.length === 0 ? (
            <StockListEmpty f={f} />
          ) : mode === 'contagem' ? (
            <CountList f={f} />
          ) : (
            <StockGroups f={f} />
          )}
        </>
      )}

      <StockToast f={f} />
    </div>
  );
}
