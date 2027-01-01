'use client';
import dynamic from 'next/dynamic';
import type { Dispatch, FormEvent, RefObject, SetStateAction } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { WhatsAppIcon } from '@/components/contact/WhatsApp';
import type { useAuth } from '@/components/providers/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import { IconCheck, IconSearch, IconArrowRightShort, IconClose, IconUser } from '@/components/ui/Icon';
import { NavLink } from '@/components/ui/NavLink';
import { warmCatalog } from '@/lib/catalog/catalog.client';
import { CATEGORIES } from '@/lib/catalog/productOptions';
import { christmasCountdownText } from '@/lib/content/christmas';
import { whatsappWithText } from '@/lib/content/whatsapp';
import type { useOverlay } from '@/lib/hooks/useOverlay';
import { formatCurrency } from '@/lib/utils/format';

// Partes do cabeçalho da loja (Header.tsx): faixa de aviso, barra do frete
// grátis e o menu do celular.

// Só baixa quando a busca abre (antes vinha em toda página da loja).
export const SearchSuggestions = dynamic(
  () => import('@/components/layout/SearchSuggestions').then(m => m.SearchSuggestions),
  { ssr: false },
);

export const NAV_LINKS = [
  { href: '/produtos', label: 'Produtos' },
  { href: '/guia-de-tamanhos', label: 'Guia de tamanhos' },
  { href: '/sobre', label: 'Sobre' },
];

/** Faixa de aviso da loja no topo (no Natal, com a contagem). */
export function HeaderTopbar({
  christmas,
  topbarText,
  now,
}: {
  christmas: boolean;
  topbarText: string | undefined;
  now: number | null;
}) {
  return (
    <>
      {christmas ? (
        // Natal: a mesma faixa de sempre, com a contagem para o Natal na
        // frente do aviso da loja. No celular não cabem as duas frases: fica
        // o aviso da loja (pausa nas vendas, frete), que é o que muda a compra.
        // aside: a faixa fica fora do cabeçalho e, sem marco, o leitor de tela
        // (e o axe) a deixavam solta na página.
        <aside
          aria-label="Aviso da loja"
          className="theme-locked truncate bg-ink px-4 py-2 text-center text-[12px] leading-4 text-paper/70"
        >
          <span className={`text-paper/80 ${topbarText ? 'max-sm:hidden' : ''}`}>
            {now === null ? 'Natal Mikma' : christmasCountdownText(now)}
          </span>
          {topbarText && (
            <>
              <span className="max-sm:hidden"> · </span>
              {topbarText}
            </>
          )}
        </aside>
      ) : (
        topbarText && (
          <aside
            aria-label="Aviso da loja"
            className="theme-locked bg-ink py-2 text-center text-[12px] leading-4 text-paper/70"
          >
            {topbarText}
          </aside>
        )
      )}
    </>
  );
}

/** Quanto falta para o frete grátis, logo abaixo do cabeçalho. */
export function FreeShippingProgress({
  progress,
  remaining,
  unlocked,
}: {
  progress: number;
  remaining: number;
  unlocked: boolean;
}) {
  return (
    // Altura fixa (28 px): --shop-top no globals.css conta com ela.
    <div data-frete-gratis className="h-7 border-t border-mist/60 bg-warm/50">
      <div className="container-shop flex h-full items-center gap-3">
        {/* A barra anda por transform (não pela largura): sem refazer o layout a cada item. */}
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-mist">
          <div
            className="h-full w-full -translate-x-[var(--w)] rounded-full bg-clay transition-transform duration-500 ease-out motion-reduce:transition-none"
            style={{ '--w': `${100 - progress}%` } as React.CSSProperties}
          />
        </div>
        <span className="shrink-0 text-[10px] font-medium text-mid">
          {unlocked ? (
            <span className="flex items-center gap-1 font-semibold text-clay">
              <IconCheck size={11} strokeWidth={3} strokeLinejoin="miter" />
              Frete grátis desbloqueado!
            </span>
          ) : (
            <span>
              Faltam <strong className="text-ink">{formatCurrency(remaining)}</strong> para frete grátis
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

type Auth = ReturnType<typeof useAuth>;

/**
 * Conta no celular: antes só existia dentro do menu, e quem queria entrar
 * não achava. Deslogado, o boneco leva ao login (e volta para a página onde
 * a pessoa estava); logado, a inicial leva à conta, como a pílula do
 * computador. Enquanto a sessão carrega, só o espaço (sem pulo).
 */
export function MobileAccountLink({
  user,
  loading,
  rememberHere,
}: {
  user: Auth['user'];
  loading: boolean;
  rememberHere: () => void;
}) {
  if (loading) return <span aria-hidden="true" className="h-11 w-11 md:hidden" />;
  if (user) {
    return (
      <NavLink
        href="/conta"
        aria-label="Minha conta"
        className="flex h-11 w-11 items-center justify-center rounded-full transition-[background-color,scale] duration-150 hover:bg-warm active:scale-90 md:hidden"
      >
        <span
          aria-hidden="true"
          className="font-display flex h-7 w-7 items-center justify-center rounded-full bg-clay text-[0.95rem] text-paper"
        >
          {(user.displayName || user.email || '?').trim().charAt(0).toUpperCase()}
        </span>
      </NavLink>
    );
  }
  return (
    <NavLink
      href="/entrar"
      onClick={rememberHere}
      aria-label="Entrar na sua conta"
      className="flex h-11 w-11 items-center justify-center rounded-full text-mid transition-[color,background-color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90 md:hidden"
    >
      <IconUser size={18} strokeWidth={1.7} />
    </NavLink>
  );
}

interface HeaderDrawerProps {
  drawer: ReturnType<typeof useOverlay>;
  drawerRef: RefObject<HTMLDivElement | null>;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
  handleSearch: (e: FormEvent) => void;
  mobileSearchRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  pathname: string;
  user: Auth['user'];
  isGuest: Auth['isGuest'];
  authLoading: boolean;
  logout: Auth['logout'];
  rememberHere: () => void;
  waHref: string | null | undefined;
}

/** Menu do celular (gaveta da esquerda): busca, categorias, conta e contato. */
export function HeaderDrawer({
  drawer,
  drawerRef,
  setMenuOpen,
  handleSearch,
  mobileSearchRef,
  query,
  setQuery,
  pathname,
  user,
  isGuest,
  authLoading,
  logout,
  rememberHere,
  waHref,
}: HeaderDrawerProps) {
  if (!drawer.mounted) return null;
  return (
    <div className="overlay-backdrop fixed inset-0 z-50" data-state={drawer.state} onClick={() => setMenuOpen(false)}>
      <div
        ref={drawerRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        data-variant="drawer-left"
        className="bg-paper overlay-panel absolute top-0 left-0 flex h-full w-[300px] max-w-[85vw] flex-col overflow-hidden rounded-r-3xl pb-[env(safe-area-inset-bottom)] shadow-modal"
        onClick={e => e.stopPropagation()}
      >
        <div className="border-mist flex h-[60px] items-center justify-between border-b px-5">
          <NavLink href="/" onClick={() => setMenuOpen(false)}>
            <BrandLogo alt="Mikma Lençóis – início" className="h-9 w-auto object-contain" />
          </NavLink>
          <button
            type="button"
            className="btn-ghost h-11 w-11 !p-0"
            onClick={() => setMenuOpen(false)}
            aria-label="Fechar menu"
          >
            <IconClose size={15} strokeLinejoin="miter" />
          </button>
        </div>

        {/* Search mobile */}
        <div className="border-mist border-b px-4 py-3">
          <form
            onSubmit={handleSearch}
            className="border bg-paper flex h-11 items-center gap-2 rounded-full border-mist-d px-4 transition-colors duration-150 focus-within:border-ink"
          >
            <IconSearch size={13} strokeLinejoin="miter" className="shrink-0 text-faint" />
            <input
              ref={mobileSearchRef}
              onFocus={warmCatalog}
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Buscar…"
              aria-label="Buscar produtos"
              enterKeyHint="search"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
            />
            <button type="submit" className="sr-only">
              Buscar
            </button>
          </form>
          <SearchSuggestions
            query={query}
            onPick={() => {
              setMenuOpen(false);
              setQuery('');
            }}
            // Três: com o teclado aberto sobra meia tela, e o que passa dela
            // ficava escondido, sem rolar.
            max={3}
            className="-mx-4 mt-2"
          />
        </div>

        {/* Links principais em tipo de título, cada um numa linha com
            seta; conta e atalhos ficam embaixo, menores. Antes era uma
            lista de texto 15px solta num painel quase vazio. */}
        <nav
          aria-label="Menu"
          // Trocar de página já fecha o menu. Link da mesma página (outra
          // categoria em Produtos) não troca o caminho: a lista mudava atrás
          // do menu aberto e parecia que o toque não tinha funcionado.
          onClick={e => {
            const link = (e.target as Element).closest('a');
            if (link?.pathname === pathname) setMenuOpen(false);
          }}
          className="flex flex-1 scroll-fade-y flex-col overflow-y-auto"
        >
          <ul className="px-5 pt-2">
            {NAV_LINKS.map(({ href, label }, i) => {
              const active = pathname.startsWith(href);
              return (
                <li
                  key={href}
                  className="border-mist animate-drawer-item border-b"
                  style={{ animationDelay: `${40 + i * 30}ms` }}
                >
                  <NavLink
                    href={href}
                    // O menu só monta aberto: a lista chega enquanto a pessoa lê.
                    prefetch={href === '/produtos' ? true : null}
                    aria-current={active ? 'page' : undefined}
                    className={`font-display group flex items-center justify-between py-4 text-[1.6rem] leading-none tracking-[-0.01em] transition-colors ${active ? 'text-clay' : 'text-ink hover:text-clay'}`}
                  >
                    {label}
                    <IconArrowRightShort
                      strokeWidth={1.6}
                      className={`shrink-0 transition-[translate,color] duration-200 group-hover:translate-x-0.5 ${active ? 'text-clay' : 'text-faint'}`}
                    />
                  </NavLink>
                </li>
              );
            })}
          </ul>

          {/* Atalho direto para cada categoria (antes eram dois toques:
              Produtos e depois o filtro). */}
          <div className="animate-drawer-item px-5 pt-5" style={{ animationDelay: `${40 + NAV_LINKS.length * 30}ms` }}>
            <p className="mb-2.5 text-[13px] font-semibold text-faint">Categorias</p>
            {/* A categoria aberta agora fica marcada (antes as três eram
                iguais, e quem estava em Fronhas não via onde estava). O
                menu só monta no navegador, depois do toque: ler a URL aqui
                não muda o HTML do servidor. */}
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map(c => {
                const here =
                  pathname === '/produtos' && new URLSearchParams(window.location.search).get('categoria') === c;
                return (
                  <NavLink
                    key={c}
                    href={`/produtos?categoria=${encodeURIComponent(c)}`}
                    prefetch
                    aria-current={here ? 'page' : undefined}
                    className={`border inline-flex h-11 items-center rounded-full px-4 text-[13px] font-medium transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.97] ${here ? 'border-ink bg-ink text-paper' : 'border-mist text-ink hover:border-ink'}`}
                  >
                    {c}
                  </NavLink>
                );
              })}
            </div>
          </div>

          <div
            className="animate-drawer-item flex flex-col gap-1 px-5 pt-7 pb-6"
            style={{ animationDelay: `${40 + NAV_LINKS.length * 30}ms` }}
          >
            {authLoading ? null : user ? (
              <>
                <p className="mb-2 text-[13px] font-semibold text-faint">Sua conta</p>
                <NavLink
                  href="/conta"
                  className="flex min-h-11 items-center text-[15px] text-ink transition-colors hover:text-clay"
                >
                  Minha conta
                </NavLink>
                <NavLink
                  href="/conta/pedidos"
                  className="flex min-h-11 items-center text-[15px] text-ink transition-colors hover:text-clay"
                >
                  Meus pedidos
                </NavLink>
                <NavLink
                  href="/favoritos"
                  className="flex min-h-11 items-center text-[15px] text-ink transition-colors hover:text-clay"
                >
                  Favoritos
                </NavLink>
                {(user.role === 'seller' || user.role === 'admin') && (
                  <NavLink
                    href="/painel"
                    className="flex min-h-11 items-center text-[15px] text-ink transition-colors hover:text-clay"
                  >
                    Painel
                  </NavLink>
                )}
                <button
                  onClick={logout}
                  className="min-h-11 text-left text-[15px] text-faint transition-colors hover:text-ink"
                >
                  Sair da conta
                </button>
              </>
            ) : (
              <>
                {/* Convidado: as compras sem cadastro deste aparelho ficam em Meus pedidos. */}
                {isGuest && (
                  <NavLink
                    href="/conta/pedidos"
                    className="mb-2 flex min-h-11 items-center text-[15px] text-ink transition-colors hover:text-clay"
                  >
                    Meus pedidos
                  </NavLink>
                )}
                <p className="mb-4 text-[13px] leading-relaxed text-mid">
                  {isGuest
                    ? 'Crie sua conta para ver os pedidos em qualquer aparelho e salvar favoritos.'
                    : 'Entre para acompanhar pedidos e salvar favoritos.'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <NavLink
                    href="/entrar"
                    onClick={rememberHere}
                    className="btn-outline justify-center py-3 text-[13px]"
                  >
                    Entrar
                  </NavLink>
                  <NavLink href="/cadastro" onClick={rememberHere} className="btn-clay justify-center py-3 text-[13px]">
                    Criar conta
                  </NavLink>
                </div>
              </>
            )}
          </div>
        </nav>

        {waHref && (
          <a
            href={whatsappWithText(waHref, 'Olá! Vim pelo site da Mikma e tenho uma dúvida.')}
            target="_blank"
            rel="noopener noreferrer"
            className="mx-5 mb-4 flex items-center gap-2.5 py-2 text-[14px] text-mid transition-colors hover:text-ink"
          >
            <WhatsAppIcon size={17} />
            Falar no WhatsApp
          </a>
        )}
        <div className="border-mist flex items-center justify-between border-t px-5 py-4">
          <p className="text-[12px] text-faint">Blumenau · SC · Brasil</p>
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}
