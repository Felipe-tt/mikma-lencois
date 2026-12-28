'use client';
import Image from 'next/image';
import Link from 'next/link';

import { Checkbox } from '@/components/ui/Checkbox';
import { IconProducts, IconSearch } from '@/components/ui/Icon';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

// Partes da lista de produtos do painel: linha, lista vazia, barra das
// alterações em massa e o esqueleto da lista carregando.

/** Estoque da linha: sem linhas cadastradas, quantidade ou esgotado. */
function StockLine({ id, stock }: { id: string; stock: Record<string, number> }) {
  if (!(id in stock)) {
    return (
      // Produto sem nenhuma linha no estoque (o salvar caiu no
      // meio): abrir e salvar de novo cria as linhas que faltam.
      <Link
        href={`/painel/produtos/${id}`}
        title="Abra e salve o produto de novo para criar o estoque"
        className="text-[15px] font-semibold text-amber-800 underline-offset-2 hover:underline sm:text-[12.5px] dark:text-amber-200"
      >
        Sem estoque cadastrado
      </Link>
    );
  }
  if (stock[id] > 0) {
    return (
      <p className="text-[15px] text-mid sm:text-[12.5px]">
        <span className="tabular-nums font-semibold text-ink">{stock[id]}</span> em estoque
      </p>
    );
  }
  return <p className="text-[15px] font-semibold text-red-700 sm:text-[12.5px] dark:text-red-400">Esgotado</p>;
}

export function ProductRow({
  p,
  last,
  selected,
  busyAction,
  stock,
  onToggle,
  onToggleActive,
  onDelete,
  rememberPlace,
}: {
  p: Product;
  last: boolean;
  selected: boolean;
  busyAction: 'visivel' | 'apagar' | null;
  stock: Record<string, number> | null;
  onToggle: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
  rememberPlace: () => void;
}) {
  const isBusy = busyAction !== null;
  return (
    <div
      className={`grid grid-cols-[20px_40px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 px-4 py-3 transition-colors hover:bg-warm lg:grid-cols-[20px_44px_minmax(0,1fr)_96px_88px_88px_auto] lg:gap-4 ${selected ? 'bg-clay/5' : ''} ${last ? '' : 'border-mist border-b'}`}
    >
      {/* Área de toque de 44px sem mexer na coluna de 20px. */}
      <label className="-m-3 flex cursor-pointer p-3">
        <Checkbox checked={selected} onChange={onToggle} aria-label={`Selecionar ${p.name}`} />
      </label>
      {/* Thumb */}
      <div className="border border-mist relative h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-warm">
        {p.images?.[0] ? (
          <Image src={p.images[0]} alt="" fill className="object-cover" sizes="40px" />
        ) : (
          <div className="flex h-full items-center justify-center">
            <span className="font-display text-[15px] text-faint sm:text-sm">M</span>
          </div>
        )}
      </div>

      {/* Name */}
      <div className="min-w-0">
        <p className="line-clamp-2 text-[15px] leading-snug font-medium text-ink lg:line-clamp-1 lg:text-sm">
          {p.name}
        </p>
        <p className="text-[15px] text-faint sm:text-[13px] lg:hidden">
          {p.category} · <span className="font-semibold text-ink">{formatCurrency(p.price)}</span>
        </p>
        {stock && <StockLine id={p.id} stock={stock} />}
      </div>

      {/* Category, desktop */}
      <span className="hidden truncate text-sm text-mid sm:text-[12px] lg:block">{p.category}</span>

      {/* Price, desktop */}
      <span className="font-display hidden text-right text-[15px] text-ink sm:text-sm lg:block">
        {formatCurrency(p.price)}
      </span>

      {/* Status */}
      <div className="hidden justify-center lg:flex">
        <button
          onClick={onToggleActive}
          disabled={isBusy}
          aria-label={`${p.active ? 'Visível' : 'Oculto'}: ${p.name}, ${p.active ? 'toque para esconder da loja' : 'toque para mostrar na loja'}`}
          className={`border min-h-7 px-2.5 py-1 text-sm font-bold transition-colors disabled:cursor-wait disabled:opacity-50 sm:text-[12px] ${p.active ? 'border-clay-l text-clay hover:bg-clay hover:text-paper' : 'border-mist text-faint hover:bg-warm'} rounded-full`}
        >
          {busyAction === 'visivel' ? '…' : p.active ? 'Visível' : 'Oculto'}
        </button>
      </div>

      {/* Actions: no celular vão numa segunda linha, senão espremiam
          o nome do produto até "Len…". */}
      <div className="col-span-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:pl-8 lg:col-span-1 lg:justify-end lg:pl-0">
        {/* Chave, e não etiqueta: antes "Aparece no site" parecia só
            um aviso e um toque sem querer escondia o produto. */}
        <label
          className={`flex min-h-12 items-center gap-2.5 select-none lg:hidden ${isBusy ? 'opacity-50' : 'cursor-pointer'}`}
        >
          <button
            type="button"
            role="switch"
            aria-checked={p.active}
            aria-label={`${p.name} aparece na loja`}
            onClick={onToggleActive}
            disabled={isBusy}
            className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150 ${p.active ? 'bg-clay-l' : 'bg-mist'}`}
          >
            <span
              className={`bg-white absolute top-0.5 left-0.5 h-5 w-5 rounded-full shadow-sm transition-transform duration-150 dark:bg-warm ${p.active ? 'translate-x-4' : 'translate-x-0'}`}
            />
          </button>
          <span
            className={`text-[15px] font-semibold whitespace-nowrap sm:text-[14px] ${p.active ? 'text-ink' : 'text-faint'}`}
          >
            {p.active ? 'Na loja' : 'Escondido'}
          </span>
        </label>

        <div className="flex items-center gap-1">
          <Link
            href={`/painel/produtos/${p.id}`}
            onClick={rememberPlace}
            // Com borda no celular: era só texto e não parecia botão.
            className="border inline-flex min-h-12 items-center rounded-xl border-clay-l/50 px-4 text-[15px] font-semibold text-clay-d transition-colors hover:bg-warm active:bg-warm lg:min-h-9 lg:border-transparent lg:px-3 lg:text-[13px] dark:text-clay"
          >
            Editar
          </Link>
          <button
            onClick={onDelete}
            disabled={isBusy}
            aria-label={`Apagar ${p.name}`}
            className="inline-flex min-h-12 items-center rounded-xl px-3 text-[15px] font-semibold text-faint transition-colors hover:bg-red-50 hover:text-red-700 active:bg-red-50 disabled:opacity-50 lg:min-h-9 lg:text-[13px]"
          >
            {busyAction === 'apagar' ? 'Apagando…' : 'Apagar'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Mesmo desenho da tela pronta (texto, busca, botões, filtros e linhas), para nada pular quando a lista chega. */
export function ProductsSkeleton() {
  return (
    <div className="mx-auto max-w-6xl" aria-busy="true">
      <span className="sr-only">Carregando produtos</span>
      <div className="mb-6">
        <div className="skeleton mt-1 h-4 w-3/4 max-w-md rounded-sm" />
      </div>
      <div className="mb-3 flex flex-col gap-3 sm:flex-row">
        <div className="skeleton h-12 flex-1 rounded-xl" />
        <div className="grid grid-cols-[1fr_auto] gap-3 sm:flex">
          <div className="skeleton h-12 rounded-xl sm:w-40" />
          <div className="skeleton h-12 w-36 rounded-xl" />
        </div>
      </div>
      <div className="mb-4 flex gap-1.5 overflow-hidden">
        {[64, 76, 76, 112].map((w, i) => (
          <div key={i} className="skeleton h-12 shrink-0 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <div className="mb-4 h-12" />
      <div className="border border-mist bg-paper overflow-hidden rounded-xl">
        {[1, 2, 3, 4].map(i => (
          <div
            key={i}
            className="border-mist grid grid-cols-[20px_40px_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 border-b px-4 py-3 last:border-b-0 lg:grid-cols-[20px_44px_minmax(0,1fr)] lg:gap-4"
          >
            <div className="skeleton h-5 w-5 rounded-md" />
            <div className="skeleton h-10 w-10 rounded-xl" />
            <div className="flex flex-col gap-1.5">
              <div className="skeleton h-4 w-2/3 max-w-xs rounded-sm" />
              <div className="skeleton h-3.5 w-1/3 max-w-[10rem] rounded-sm" />
            </div>
            <div className="col-span-3 h-12 lg:hidden" />
          </div>
        ))}
      </div>
    </div>
  );
}

function emptyText(hasProducts: boolean, searching: boolean): string {
  if (!hasProducts) return 'Você ainda não cadastrou nenhum produto.';
  return searching ? 'Nenhum produto com esse nome nestes filtros.' : 'Nenhum produto nestes filtros.';
}

export function ProductsEmpty({
  hasProducts,
  searching,
  onClear,
}: {
  hasProducts: boolean;
  searching: boolean;
  onClear: () => void;
}) {
  return (
    // Com filtro ligado e nada na lista, a loja TEM produtos: antes dizia
    // "Você ainda não cadastrou nenhum produto" ao filtrar uma categoria vazia.
    <div className="border border-mist bg-paper rounded-xl px-4 py-14 text-center">
      {hasProducts ? (
        <IconSearch size={36} className="mx-auto mb-3 text-mist" />
      ) : (
        <IconProducts size={36} className="mx-auto mb-3 text-mist" />
      )}
      <p className="text-[15px] text-faint sm:text-sm">{emptyText(hasProducts, searching)}</p>
      {!hasProducts ? (
        <Link
          href="/painel/produtos/novo"
          className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-ink px-5 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] sm:text-[14px]"
        >
          Cadastrar o primeiro produto
        </Link>
      ) : (
        <button
          type="button"
          onClick={onClear}
          className="border border-mist mt-4 inline-flex min-h-12 items-center rounded-xl px-5 text-[15px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-warm active:scale-[0.97] sm:text-[13px]"
        >
          Limpar busca e filtros
        </button>
      )}
    </div>
  );
}

/** Barra das alterações em massa, enquanto houver produto marcado. */
export function BulkBar({
  count,
  canEdit,
  onClear,
  onEdit,
}: {
  count: number;
  canEdit: boolean;
  onClear: () => void;
  onEdit: () => void;
}) {
  return (
    // Sobe da borda ao marcar o primeiro produto (antes surgia de estalo
    // por cima da lista); sem movimento para quem pediu menos animação.
    <div
      data-panel-bar
      className="above-panel-tabbar border-mist fixed right-0 left-0 z-40 border-t bg-paper/95 shadow-modal backdrop-blur-sm motion-safe:animate-slide-up motion-safe:[animation-duration:220ms] lg:left-64 lg:pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
        <p
          aria-live="polite"
          className="tabular-nums text-[15px] font-semibold whitespace-nowrap text-ink sm:text-[13px]"
        >
          {count} selecionado{count === 1 ? '' : 's'}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onClear}
            className="min-h-12 rounded-xl px-3 text-[15px] font-medium text-mid transition-colors hover:bg-warm hover:text-ink active:bg-warm sm:text-[13px]"
          >
            Limpar
          </button>
          <button
            type="button"
            onClick={onEdit}
            disabled={!canEdit}
            className="min-h-12 rounded-xl bg-ink px-4 text-[15px] font-semibold whitespace-nowrap text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50 sm:text-[13px]"
          >
            {/* No celular só "Alterar": o número já está ao lado. */}
            Alterar<span className="sr-only sm:not-sr-only"> selecionados</span>
          </button>
        </div>
      </div>
    </div>
  );
}
