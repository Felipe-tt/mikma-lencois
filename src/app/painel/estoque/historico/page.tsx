'use client';
import { useMemo, useState } from 'react';

import { PanelBackLink } from '@/components/panel/PanelBackLink';
import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { IconBox, IconSearch } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { ORDER_STOCK_SOURCE_LABEL, type OrderStockSource } from '@/lib/inventory/stockHistory';
import { foldText } from '@/lib/shared/text';
import { formatDateTime } from '@/lib/utils/format';

import { groupHistoryRows, groupTitle, historyTotals, movementSign } from './historyRows';

interface MovementLog {
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string;
  date: string;
  by?: string;
  saleId?: string;
  source?: OrderStockSource;
}
interface InventoryItem {
  id: string;
  productId: string;
  productName?: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  history?: MovementLog[];
}

/** Linhas na tela; os totais somam todas. */
const ROWS_SHOWN = 300;

type FlatMovement = MovementLog & { itemId: string; productName: string; variantLabel: string };

// Cartão agrupado: entrada com um verde de leve, saída com o fundo neutro
// da loja. Antes os dois eram verdes e a venda parecia mercadoria chegando.
type GroupKind = 'in' | 'out' | 'mixed';
function groupKind(lines: Array<{ type: MovementLog['type'] }>): GroupKind {
  if (lines.every(l => l.type === 'in')) return 'in';
  if (lines.every(l => l.type === 'out')) return 'out';
  return 'mixed';
}
const GROUP_TONE: Record<GroupKind, { box: string; title: string }> = {
  in: { box: 'bg-emerald-50/50 dark:bg-emerald-500/10', title: 'text-emerald-800 dark:text-emerald-300' },
  out: { box: 'bg-warm/50', title: 'text-ink' },
  mixed: { box: '', title: 'text-ink' },
};

export default function StockHistoryPage() {
  const { items, loading, loadError } = useInventoryItems<InventoryItem>('estoque/historico');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'todos' | 'in' | 'out'>('todos');

  const movements = useMemo<FlatMovement[]>(() => {
    const flat: FlatMovement[] = [];
    for (const item of items) {
      for (const m of item.history || []) {
        flat.push({
          ...m,
          itemId: item.id,
          productName: item.productName || item.id,
          variantLabel: variantLabel(item.variant),
        });
      }
    }
    return flat
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .filter(m => typeFilter === 'todos' || m.type === typeFilter)
      .filter(m => {
        // Sem acento e sem maiúscula: "lencol" acha "Lençol" (antes não achava).
        if (!search) return true;
        const q = foldText(search);
        return [
          m.productName,
          m.variantLabel,
          m.reason,
          m.source ? ORDER_STOCK_SOURCE_LABEL[m.source] : '',
          m.by || '',
        ].some(t => foldText(t).includes(q));
      });
  }, [items, search, typeFilter]);

  // Várias peças da mesma movimentação (venda no carrinho, entrada com
  // etiqueta) viram um cartão só, em vez de N linhas soltas
  const displayRows = useMemo(() => groupHistoryRows(movements.slice(0, ROWS_SHOWN)), [movements]);

  const filtered = search !== '' || typeFilter !== 'todos';
  const totals = useMemo(() => historyTotals(movements), [movements]);

  if (loading) {
    return (
      <div className="mx-auto flex max-w-6xl flex-col gap-2">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="skeleton h-[52px] rounded-xl" />
        ))}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl">
        <PanelErrorState message="Não foi possível carregar o histórico." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      {/* Voltar em cima do título: ao lado, espremia o título e o texto em
          quatro linhas no celular. */}
      <div className="mb-6">
        <PanelBackLink href="/painel/estoque">Voltar ao estoque</PanelBackLink>
        <h1 className="font-display text-2xl font-normal text-ink">Histórico de estoque</h1>
        <p className="mt-1 text-[15px] text-mid sm:text-[13px]">
          Tudo o que entrou e saiu do estoque, do mais novo para o mais antigo.
        </p>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3">
        <div className="bg-paper border border-mist rounded-xl px-3 py-3 text-center">
          <p className="mb-1 text-[15px] font-semibold text-mid sm:text-[13px]">
            {filtered ? 'Peças que saíram (nesta busca)' : 'Peças que saíram'}
          </p>
          <p className="text-2xl font-bold text-ink">{totals.out}</p>
        </div>
        <div className="bg-paper border border-mist rounded-xl px-3 py-3 text-center">
          <p className="mb-1 text-[15px] font-semibold text-mid sm:text-[13px]">
            {filtered ? 'Peças que entraram (nesta busca)' : 'Peças que entraram'}
          </p>
          <p className="text-2xl font-bold text-emerald-700">{totals.inn}</p>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1">
          <IconSearch
            size={14}
            strokeLinejoin="miter"
            className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <input
            type="search"
            aria-label="Buscar no histórico"
            placeholder="Buscar"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="border border-mist bg-paper min-h-12 w-full rounded-xl py-2.5 pr-3 pl-9 text-[15px] focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:min-h-0 sm:text-sm"
          />
        </div>
        <Select
          ariaLabel="Filtrar movimentações"
          value={typeFilter}
          onChange={v => setTypeFilter(v as 'todos' | 'in' | 'out')}
          options={[
            { value: 'todos', label: 'Tudo' },
            { value: 'out', label: 'Só saídas' },
            { value: 'in', label: 'Só entradas' },
          ]}
          triggerClassName="border border-mist bg-paper px-3 py-2.5 text-[15px] sm:text-sm focus:outline-none rounded-xl flex items-center justify-between gap-2 cursor-pointer hover:border-ink/20 transition-colors min-h-12 sm:min-h-0 min-w-[132px] sm:min-w-[160px]"
        />
      </div>

      {displayRows.length === 0 ? (
        <div className="border border-mist bg-paper rounded-xl py-16 text-center">
          <IconBox size={40} className="mx-auto mb-3 text-mist" />
          {filtered ? (
            <>
              <p className="text-[15px] text-ink sm:text-sm">Nada encontrado com essa busca.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('todos');
                }}
                className="border border-mist mt-3 inline-flex min-h-12 items-center rounded-xl px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:min-h-10 sm:text-sm"
              >
                Mostrar tudo
              </button>
            </>
          ) : (
            <>
              <p className="text-[15px] text-ink sm:text-sm">Nada registrado ainda.</p>
              <p className="mx-auto mt-1 max-w-xs px-4 text-[15px] text-mid sm:text-[13px]">
                Quando uma peça for vendida ou chegar mercadoria nova, aparece aqui.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="border border-mist bg-paper divide-y divide-mist rounded-xl">
          {displayRows.map((row, i) =>
            row.kind === 'single' ? (
              <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  {/* Nome inteiro: cortado em "Lençol Casal Malha Bra…" não dava
                      para saber qual peça era. */}
                  <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[13px]">
                    {row.m.productName} <span className="font-normal text-faint">· {row.m.variantLabel}</span>
                  </p>
                  <p className="text-[14px] text-mid sm:text-[12px]">
                    {row.m.source && (
                      <span
                        className={`mr-1.5 inline-block rounded-full px-1.5 py-px text-sm font-semibold sm:text-[12px] ${row.m.source === 'online_sale' ? 'bg-clay-l/10 text-clay-d' : 'bg-warm text-mid'}`}
                      >
                        {ORDER_STOCK_SOURCE_LABEL[row.m.source]}
                      </span>
                    )}
                    {row.m.reason}
                    {row.m.by ? `, ${row.m.by}` : ''}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className={`text-[15px] font-bold sm:text-[13px] ${row.m.type === 'out' ? 'text-red-600' : row.m.type === 'adjust' ? 'text-faint' : 'text-emerald-700'}`}
                  >
                    {movementSign(row.m.type)}
                    {row.m.quantity}
                  </p>
                  <p className="text-[14px] text-faint sm:text-[12px]">{formatDateTime(row.m.date)}</p>
                </div>
              </div>
            ) : (
              <div key={i} className={`px-4 py-2.5 ${GROUP_TONE[groupKind(row.lines)].box}`}>
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <p className={`text-[15px] font-bold sm:text-[12px] ${GROUP_TONE[groupKind(row.lines)].title}`}>
                    {groupTitle(row.lines)}
                    {row.lines[0].by ? `, ${row.lines[0].by}` : ''}
                  </p>
                  <p className="shrink-0 text-sm text-faint sm:text-[12px]">{formatDateTime(row.date)}</p>
                </div>
                <div className="flex flex-col gap-0.5 pl-1">
                  {row.lines.map((l, j) => (
                    <p key={j} className="text-[15px] text-ink sm:text-[12px]">
                      <span
                        className={`font-semibold ${l.type === 'out' ? 'text-red-600' : l.type === 'adjust' ? 'text-faint' : 'text-emerald-700'}`}
                      >
                        {movementSign(l.type)}
                        {l.quantity}
                      </span>{' '}
                      {l.productName} · {l.variantLabel}
                    </p>
                  ))}
                </div>
              </div>
            ),
          )}
        </div>
      )}
      {movements.length > ROWS_SHOWN && (
        <p className="mt-3 text-center text-[15px] text-faint sm:text-[12px]">
          Mostrando as {ROWS_SHOWN} movimentações mais recentes. Os totais lá em cima contam todas as {movements.length}
          .
        </p>
      )}
    </div>
  );
}
