'use client';

import { InventoryAuditPanel } from '@/components/panel/InventoryAuditPanel';
import { PanelErrorState } from '@/components/panel/PanelErrorState';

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

export default function StockPage() {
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

      {/* Conferência rara: no fim da página. Em cima, empurrava a lista e o
          mapa para baixo da dobra todo dia. */}
      {mode === 'dia' && (
        <div className="mt-8">
          <InventoryAuditPanel />
        </div>
      )}

      <StockToast f={f} />
    </div>
  );
}
