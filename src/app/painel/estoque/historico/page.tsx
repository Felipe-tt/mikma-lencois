'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { IconArrowRight, IconBox, IconSearch } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { ORDER_STOCK_SOURCE_LABEL, type OrderStockSource } from '@/lib/inventory/stockHistory';
import { TIME_ZONE } from '@/lib/utils/format';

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

type FlatMovement = MovementLog & { itemId: string; productName: string; variantLabel: string };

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
      .filter(
        m =>
          !search ||
          m.productName.toLowerCase().includes(search.toLowerCase()) ||
          m.reason.toLowerCase().includes(search.toLowerCase()) ||
          (m.source ? ORDER_STOCK_SOURCE_LABEL[m.source].toLowerCase().includes(search.toLowerCase()) : false) ||
          (m.by || '').toLowerCase().includes(search.toLowerCase()),
      )
      .slice(0, 300);
  }, [items, search, typeFilter]);

  // Várias peças vendidas juntas (mesma "venda" no carrinho) viram um cartão só, em vez de N linhas soltas
  const displayRows = useMemo(() => {
    const rows: Array<
      { kind: 'sale'; saleId: string; date: string; lines: FlatMovement[] } | { kind: 'single'; m: FlatMovement }
    > = [];
    const seenSale = new Set<string>();
    for (const m of movements) {
      if (m.saleId) {
        if (seenSale.has(m.saleId)) continue;
        seenSale.add(m.saleId);
        rows.push({
          kind: 'sale',
          saleId: m.saleId,
          date: m.date,
          lines: movements.filter(x => x.saleId === m.saleId),
        });
      } else {
        rows.push({ kind: 'single', m });
      }
    }
    return rows;
  }, [movements]);

  const filtered = search !== '' || typeFilter !== 'todos';
  const totals = useMemo(() => {
    const out = movements.filter(m => m.type === 'out').reduce((s, m) => s + m.quantity, 0);
    const inn = movements.filter(m => m.type === 'in').reduce((s, m) => s + m.quantity, 0);
    return { out, inn };
  }, [movements]);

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
        <Link
          href="/painel/estoque"
          className="-ml-2 mb-1 inline-flex min-h-12 items-center gap-2 px-2 text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:min-h-10 sm:text-[13px]"
        >
          <IconArrowRight size={15} className="rotate-180" /> Voltar ao estoque
        </Link>
        <h1 className="font-display text-2xl font-normal text-ink">Histórico de estoque</h1>
        <p className="mt-1 text-[15px] text-mid sm:text-[13px]">
          Tudo o que entrou e saiu do estoque, do mais novo para o mais antigo.
        </p>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3">
        <div className="bg-paper border border-mist rounded-xl px-3 py-3 text-center">
          <p className="mb-1 text-[15px] font-semibold text-mid sm:text-[13px]">
            {filtered ? 'Saíram (nesta busca)' : 'Peças que saíram'}
          </p>
          <p className="text-2xl font-bold text-ink">{totals.out}</p>
        </div>
        <div className="bg-paper border border-mist rounded-xl px-3 py-3 text-center">
          <p className="mb-1 text-[15px] font-semibold text-mid sm:text-[13px]">
            {filtered ? 'Entraram (nesta busca)' : 'Peças que entraram'}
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
            placeholder="Buscar peça, motivo ou pessoa"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="border border-mist bg-paper min-h-12 w-full rounded-xl py-2.5 pr-3 pl-9 text-[15px] sm:min-h-0 focus:border-clay-l/40 focus:ring-2 focus:ring-clay-l/20 focus:outline-none sm:text-sm"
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
                className="mt-3 inline-flex min-h-12 items-center rounded-xl border border-mist px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:min-h-10 sm:text-sm"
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
                  <p className="truncate text-[15px] font-semibold text-ink sm:text-[13px]">
                    {row.m.productName} <span className="font-normal text-faint">· {row.m.variantLabel}</span>
                  </p>
                  <p className="truncate text-[14px] text-mid sm:text-[12px]">
                    {row.m.source && (
                      <span
                        className={`mr-1.5 inline-block rounded-full px-1.5 py-px text-[13px] font-semibold sm:text-[12px] ${row.m.source === 'online_sale' ? 'bg-clay-l/10 text-clay-d' : 'bg-warm text-mid'}`}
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
                    {row.m.type === 'out' ? '−' : row.m.type === 'adjust' ? '±' : '+'}
                    {row.m.quantity}
                  </p>
                  <p className="text-[14px] text-faint sm:text-[12px]">
                    {new Date(row.m.date).toLocaleString('pt-BR', { timeZone: TIME_ZONE })}
                  </p>
                </div>
              </div>
            ) : (
              <div key={i} className="rounded-xl bg-emerald-50/40 px-4 py-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <p className="text-[15px] font-bold text-emerald-800 sm:text-[12px]">
                    Venda com {row.lines.length} {row.lines.length === 1 ? 'item' : 'itens'}
                    {row.lines[0].by ? `, ${row.lines[0].by}` : ''}
                  </p>
                  <p className="shrink-0 text-[13px] text-faint sm:text-[12px]">
                    {new Date(row.date).toLocaleString('pt-BR', { timeZone: TIME_ZONE })}
                  </p>
                </div>
                <div className="flex flex-col gap-0.5 pl-1">
                  {row.lines.map((l, j) => (
                    <p key={j} className="text-[15px] text-ink sm:text-[12px]">
                      <span className="font-semibold text-red-600">−{l.quantity}</span> {l.productName} ·{' '}
                      {l.variantLabel}
                    </p>
                  ))}
                </div>
              </div>
            ),
          )}
        </div>
      )}
      {movements.length === 300 && (
        <p className="mt-3 text-center text-[13px] text-faint sm:text-[12px]">
          Mostrando as 300 movimentações mais recentes.
        </p>
      )}
    </div>
  );
}
