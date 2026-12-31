'use client';
import type { ReactNode } from 'react';

import { Avatar } from '@/components/cart/BuildUi';
import { Toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils/format';
import type { CartItem } from '@/types';

// Partes da tela principal do "montar junto" (page.tsx): catálogo, abas,
// carrinho vazio, faixa de trava, total no celular e avisos.

/** Faixa do carrinho travado enquanto o dono finaliza a compra. */
export function LockBanner({ msg }: { msg: string }) {
  return (
    <div
      role="status"
      className="shrink-0 border-b border-amber-300/60 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <p className="flex items-center gap-2 px-4 py-2.5 text-[12.5px] font-semibold md:px-6">
        <svg
          aria-hidden="true"
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0"
        >
          <rect x="4" y="11" width="16" height="10" rx="2" />
          <path d="M8 11V7a4 4 0 018 0v4" />
        </svg>
        {msg} Os recados continuam abertos.
      </p>
    </div>
  );
}

/** Celular, fora do carrinho: total à vista com atalho. */
export function MobileTotal({ count, total, onOpen }: { count: number; total: number; onOpen: () => void }) {
  return (
    <div className="border-mist bg-paper flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:hidden">
      <span>
        <span className="block text-[11px] text-faint">
          {count} {count === 1 ? 'item' : 'itens'}
        </span>
        <span className="font-display tabular-nums block text-lg leading-none text-ink">{formatCurrency(total)}</span>
      </span>
      <button
        type="button"
        onClick={onOpen}
        className="h-11 rounded-full bg-ink px-5 text-[13px] font-semibold text-paper transition-[scale] active:scale-[0.96]"
      >
        Ver carrinho
      </button>
    </div>
  );
}

/** Avisos flutuantes: novidade de outra pessoa, erro e o desfazer do item tirado. */
export function BuildToasts({
  toast,
  error,
  onCloseError,
  removed,
  onRemovedTimeout,
  onUndo,
}: {
  toast: { by: string; text: string } | null | undefined;
  error: string;
  onCloseError: () => void;
  removed: CartItem | null;
  onRemovedTimeout: () => void;
  onUndo: () => void;
}) {
  return (
    <>
      {/* No celular, abaixo das abas: em cima delas o toque não pegava. */}
      <Toast
        open={!!toast}
        from="above"
        className="pointer-events-none fixed top-32 left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 md:top-16"
      >
        {toast && (
          <div className="flex items-center gap-3 rounded-full bg-ink py-2 pr-5 pl-2 text-paper shadow-lg">
            <Avatar name={toast.by} size={28} ring={false} />
            <span className="text-[13px] leading-snug">
              <strong>{toast.by}</strong> {toast.text}
            </span>
          </div>
        )}
      </Toast>
      {/* Erros num aviso flutuante: aparecem mesmo rolando o catálogo. */}
      <Toast
        open={!!error}
        role="alert"
        from="above"
        className="fixed top-16 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2"
      >
        {error && (
          <div className="border flex items-center gap-3 rounded-2xl border-red-200 bg-red-50 py-1.5 pr-1.5 pl-4 text-red-700 shadow-lg">
            <span className="flex-1 text-[13px] leading-snug">{error}</span>
            <button
              type="button"
              onClick={onCloseError}
              aria-label="Fechar aviso"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-red-100"
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        )}
      </Toast>
      <Toast
        open={!!removed}
        duration={6000}
        onTimeout={onRemovedTimeout}
        resetKey={removed}
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 md:bottom-6"
      >
        {removed && (
          <div className="flex items-center gap-3 rounded-full bg-ink py-1.5 pr-1.5 pl-5 text-paper shadow-lg">
            <span className="min-w-0 flex-1 truncate text-[13px]">
              <span className="font-semibold">Item removido</span>
              <span className="text-paper/60"> · {removed.productName}</span>
            </span>
            <button
              type="button"
              onClick={onUndo}
              className="relative h-10 shrink-0 rounded-full bg-paper/10 px-4 text-[13px] font-semibold transition-[background-color,scale] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] hover:bg-paper/20 active:scale-[0.96]"
            >
              Desfazer
            </button>
          </div>
        )}
      </Toast>
    </>
  );
}

export function TabButton({
  active,
  label,
  badge,
  onSelect,
}: {
  active: boolean;
  label: string;
  badge: number | undefined;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onSelect}
      className={`relative h-11 flex-1 rounded-full text-[13px] font-semibold transition-colors ${active ? 'bg-ink text-paper' : 'text-mid hover:text-ink'}`}
    >
      {label}
      {!!badge && (
        <span
          className={`tabular-nums ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${active ? 'bg-paper/20 text-paper' : 'bg-clay text-paper'}`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

export function CartEmpty({ onChoose }: { onChoose: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
      <p className="font-display text-xl text-ink">Carrinho vazio</p>
      <p className="mt-1 text-[13px] text-mid">Escolha os produtos e eles aparecem aqui.</p>
      <button
        type="button"
        onClick={onChoose}
        className="mt-5 h-11 rounded-full bg-ink px-5 text-[13px] font-semibold text-paper md:hidden"
      >
        Escolher produtos
      </button>
    </div>
  );
}

/** Catálogo: busca, categorias e a grade de produtos. */
export function CatalogPane({
  search,
  setSearch,
  categories,
  category,
  setCategory,
  catalogCount,
  shownCount,
  catalogFailed,
  onRetry,
  children,
}: {
  search: string;
  setSearch: (v: string) => void;
  categories: string[];
  category: string;
  setCategory: (v: string) => void;
  catalogCount: number;
  shownCount: number;
  catalogFailed: boolean;
  onRetry: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label="Produtos" className="min-h-0 overflow-y-auto">
      <div className="border-mist sticky top-0 z-10 flex flex-col gap-2.5 border-b bg-paper/95 px-4 py-3 backdrop-blur-sm md:px-6 lg:flex-row lg:items-center">
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar produto"
          aria-label="Buscar produto"
          className="border border-mist bg-paper h-10 w-full shrink-0 rounded-full px-4 text-[13px] text-ink lg:w-64"
        />
        <div
          className="-mx-4 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 lg:mx-0 lg:px-0"
          role="group"
          aria-label="Categorias"
        >
          {['', ...categories].map(c => (
            <button
              key={c || 'tudo'}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
              className={`border h-8 shrink-0 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${category === c ? 'border-ink bg-ink text-paper' : 'border-mist text-mid hover:border-ink hover:text-ink'}`}
            >
              {c || 'Tudo'}
            </button>
          ))}
        </div>
      </div>
      <div className="p-4 md:p-6">
        {catalogCount > 0 && shownCount === 0 && <p className="text-sm text-mid">Nenhum produto com esse nome.</p>}
        {catalogFailed && (
          <p role="alert" className="text-sm text-mid">
            Não deu para carregar os produtos.{' '}
            <button type="button" onClick={onRetry} className="font-semibold text-ink underline underline-offset-2">
              Tentar de novo
            </button>
          </p>
        )}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 2xl:grid-cols-5">
          {catalogCount === 0 &&
            !catalogFailed &&
            [0, 1, 2, 3, 4, 5, 6, 7].map(i => (
              <li key={i} aria-hidden="true" className="aspect-[3/4] animate-pulse rounded-xl bg-warm" />
            ))}
          {children}
        </ul>
      </div>
    </section>
  );
}
