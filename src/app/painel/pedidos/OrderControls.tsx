'use client';
import React, { type RefObject } from 'react';

import { ShortcutHint } from '@/components/panel/SearchShortcut';
import { IconBox, IconTruck, IconCheck, IconHourglass, IconX, IconSearch } from '@/components/ui/Icon';
import type { Order } from '@/types';

// Filtros, busca, lista vazia, "carregar mais" e limpeza dos cancelados da
// tela de pedidos do painel.

export const FILTERS: Array<{
  id: string;
  label: string;
  Icon?: React.FC<React.SVGProps<SVGSVGElement> & { size?: number }>;
}> = [
  { id: 'todos', label: 'Todos' },
  { id: 'enviar', label: 'Para enviar', Icon: IconBox },
  { id: 'shipped', label: 'A caminho', Icon: IconTruck },
  { id: 'delivered', label: 'Entregues', Icon: IconCheck },
  { id: 'pending_payment', label: 'Esperando pagar', Icon: IconHourglass },
  { id: 'payment_expired', label: 'PIX vencido', Icon: IconHourglass },
  { id: 'cancelled', label: 'Cancelados', Icon: IconX },
];

// "Para enviar" junta os pagos e os que estão sendo separados: o pedido
// não muda de aba no meio do caminho, separa e despacha no mesmo lugar.
export const TO_SHIP = ['paid', 'preparing'];

export const ACTIVE_STATUSES = ['paid', 'preparing', 'pending_payment'];

// Contagem exata só dos que pedem ação (carregados inteiros); o histórico é
// paginado, então ali não mostra número.
function filterCount(id: string, active: Order[]): number | null {
  if (id === 'enviar') return active.filter(o => TO_SHIP.includes(o.status)).length;
  return ACTIVE_STATUSES.includes(id) ? active.filter(o => o.status === id).length : null;
}

export function OrderFilters({
  active,
  filter,
  setFilter,
}: {
  active: Order[];
  filter: string;
  setFilter: (id: string) => void;
}) {
  return (
    <div className="scrollbar-none flex gap-2 overflow-x-auto pb-1">
      {FILTERS.map(f => {
        const count = filterCount(f.id, active);
        if (count === 0 && filter !== f.id) return null;
        return (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`border flex min-h-12 shrink-0 items-center gap-1.5 px-3.5 py-2 text-[15px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.96] sm:text-[14px] ${filter === f.id ? 'border-ink bg-ink text-paper' : 'bg-paper border-mist text-mid hover:bg-warm'} rounded-full`}
          >
            {f.Icon && <f.Icon size={14} className="shrink-0" />}
            {f.label}
            {count !== null && <span className="tabular-nums text-[15px] font-bold sm:text-[13px]">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function OrderSearch({
  search,
  setSearch,
  searchRef,
}: {
  search: string;
  setSearch: (v: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="relative">
      <svg
        aria-hidden="true"
        className="absolute top-1/2 left-3 -translate-y-1/2 text-faint"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="11" cy="11" r="8" />
        <path d="M21 21l-4.35-4.35" />
      </svg>
      {/* type=search: o teclado do celular troca o Enter por "Buscar"; o X
          nativo some (o do navegador é minúsculo) e entra um de 44px. */}
      <input
        ref={searchRef}
        type="search"
        value={search}
        onChange={e => setSearch(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape' && search) {
            e.preventDefault();
            setSearch('');
          }
        }}
        placeholder="Nome do cliente ou nº do pedido"
        aria-label="Buscar pedidos"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="border border-mist bg-white peer min-h-12 w-full rounded-xl py-3 pr-12 pl-9 text-[15px] focus:border-clay-l/60 focus:ring-2 focus:ring-clay-l/20 focus:outline-none dark:bg-warm [&::-webkit-search-cancel-button]:appearance-none"
      />
      {!search && <ShortcutHint className="right-3.5" />}
      {search && (
        <button
          type="button"
          onClick={() => {
            setSearch('');
            searchRef.current?.focus();
          }}
          aria-label="Limpar busca"
          className="absolute top-1/2 right-0 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-xl text-faint transition-colors hover:text-ink"
        >
          <IconX size={14} />
        </button>
      )}
    </div>
  );
}

function emptyText(search: string, filter: string) {
  if (search && filter !== 'todos') return `Nenhum pedido nesta aba para "${search}".`;
  if (search) return `Nenhum pedido encontrado para "${search}".`;
  return filter === 'todos'
    ? 'Nenhum pedido ainda. Quando alguém comprar, ele aparece aqui.'
    : 'Nenhum pedido aqui agora.';
}

export function OrdersEmpty({
  search,
  setSearch,
  filter,
  setFilter,
}: {
  search: string;
  setSearch: (v: string) => void;
  filter: string;
  setFilter: (id: string) => void;
}) {
  return (
    <div className="px-6 py-16 text-center">
      <IconSearch size={32} className="mx-auto mb-3 text-mist" />
      <p className="text-[15px] text-faint sm:text-sm">{emptyText(search, filter)}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2 empty:hidden">
        {/* A busca olha só a aba aberta: o pedido já enviado parecia ter sumido. */}
        {filter !== 'todos' && (
          <button
            type="button"
            onClick={() => setFilter('todos')}
            className="border border-mist inline-flex min-h-12 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            {search ? 'Procurar em todos os pedidos' : 'Ver todos os pedidos'}
          </button>
        )}
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            className="border border-mist inline-flex min-h-12 items-center rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            Limpar busca
          </button>
        )}
      </div>
    </div>
  );
}

export function LoadMore({
  searching,
  loadingMore,
  onMore,
}: {
  searching: boolean;
  loadingMore: boolean;
  onMore: () => void;
}) {
  return (
    <>
      {!searching && (
        <button
          type="button"
          onClick={onMore}
          disabled={loadingMore}
          className="border border-mist bg-paper mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.99] disabled:opacity-60 sm:text-[14px]"
        >
          {loadingMore ? (
            <>
              <span className="spinner-dark" />
              Carregando…
            </>
          ) : (
            'Carregar mais pedidos'
          )}
        </button>
      )}
      {searching && (
        <p className="mt-3 text-center text-[14px] text-faint sm:text-[12px]">
          A busca olha os pedidos já carregados.{' '}
          <button type="button" onClick={onMore} className="font-semibold text-clay underline underline-offset-2">
            Carregar mais
          </button>
        </p>
      )}
    </>
  );
}

export function CancelledBar({ count, onDelete }: { count: number; onDelete: () => void }) {
  return (
    <div className="bg-paper border border-mist mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
      <p className="text-[15px] text-mid sm:text-[14px]">
        {count} pedido{count > 1 ? 's' : ''} cancelado{count > 1 ? 's' : ''} na lista.
      </p>
      <button
        onClick={onDelete}
        className="border min-h-12 rounded-full border-red-200 px-4 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-50 sm:text-[14px] dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
      >
        Apagar cancelados antigos
      </button>
    </div>
  );
}
