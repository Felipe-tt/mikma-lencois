'use client';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { LinhaDeLuzes } from '@/components/christmas/NatalDecor';
import { useWhatsApp, WhatsAppIcon } from '@/components/contact/WhatsApp';
import { useAuth } from '@/components/providers/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { NavLink } from '@/components/ui/NavLink';
import { WithPathname } from '@/components/ui/Pathname';
import { setReturnTo } from '@/lib/auth/returnTo';
import { CATEGORIES } from '@/lib/catalog/productOptions';
import { christmasCountdownText } from '@/lib/content/christmas';
import { whatsappWithText } from '@/lib/content/whatsapp';
import { useCartCount } from '@/lib/hooks/useCartCount';
import { useCartTotal } from '@/lib/hooks/useCartTotal';
import { useNow } from '@/lib/hooks/useClientOnly';
import { useOverlay } from '@/lib/hooks/useOverlay';
import { formatCurrency } from '@/lib/utils/format';

// Só baixa quando a busca abre (antes vinha em toda página da loja).
const SearchSuggestions = dynamic(
  () => import('@/components/layout/SearchSuggestions').then(m => m.SearchSuggestions),
  { ssr: false },
);

interface Props {
  topbarText?: string;
  freeShippingThresholdCents?: number;
  christmas?: boolean;
}

const NAV_LINKS = [
  { href: '/produtos', label: 'Produtos' },
  { href: '/guia-de-tamanhos', label: 'Guia de tamanhos' },
  { href: '/sobre', label: 'Sobre' },
];

export function Header(props: Props) {
  return <WithPathname>{pathname => <HeaderView {...props} pathname={pathname} />}</WithPathname>;
}

function HeaderView({
  topbarText,
  freeShippingThresholdCents = 0,
  christmas = false,
  pathname,
}: Props & { pathname: string }) {
  const now = useNow();
  const { href: waHref } = useWhatsApp();
  const { user, isGuest, logout, loading: authLoading } = useAuth();
  const count = useCartCount();
  const { total: cartTotal, hasCoupon } = useCartTotal();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  // No celular a lupa abre o menu já com o campo de busca focado (a
  // busca inline do header só existe do md pra cima).
  const [focusSearch, setFocusSearch] = useState(false);
  // Trocou de página: fecha menu e busca. Ajustado no render (padrão do
  // React para "resetar quando a prop muda"), sem um render a mais.
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMenuOpen(false);
    setSearchOpen(false);
    setQuery('');
  }
  if (!menuOpen && focusSearch) setFocusSearch(false);
  const drawer = useOverlay({
    open: menuOpen,
    onClose: () => setMenuOpen(false),
    panelRef: drawerRef,
    initialFocusRef: focusSearch ? mobileSearchRef : undefined,
  });

  useEffect(() => {
    if (searchOpen) setTimeout(() => searchRef.current?.focus(), 80);
  }, [searchOpen]);

  // Busca do computador: clicar fora fecha (antes ficava aberta por cima
  // do menu até a pessoa achar o X).
  useEffect(() => {
    if (!searchOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (searchBoxRef.current?.contains(t) || searchButtonRef.current?.contains(t)) return;
      setSearchOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [searchOpen]);

  // Esc fecha e devolve o foco à lupa: o campo some (inert) e o foco caía
  // no começo da página, o leitor de tela perdia onde estava.
  function closeSearch() {
    setSearchOpen(false);
    searchButtonRef.current?.focus();
  }

  // Entrar/Cadastrar pelo header volta pra página onde a pessoa estava
  // (antes sempre caía na home depois do login).
  function rememberHere() {
    if (/^\/(entrar|cadastro|redefinir-senha|confirmar)/.test(pathname)) return;
    setReturnTo(pathname + window.location.search);
  }

  function onSearchButton() {
    if (window.matchMedia('(min-width: 768px)').matches) {
      setSearchOpen(v => !v);
      return;
    }
    setFocusSearch(true);
    setMenuOpen(true);
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim()) {
      startNavigation(`/produtos?q=${encodeURIComponent(query.trim())}`);
      router.push(`/produtos?q=${encodeURIComponent(query.trim())}`);
      setSearchOpen(false);
      setMenuOpen(false);
      setQuery('');
    }
  }

  // Free shipping progress
  const threshold = freeShippingThresholdCents;
  const hasFreeShipping = threshold > 0;
  const remaining = Math.max(0, threshold - cartTotal);
  const progress = threshold > 0 ? Math.min(100, (cartTotal / threshold) * 100) : 0;
  const freeShippingUnlocked = cartTotal >= threshold && threshold > 0;
  // No checkout o resumo já mostra o frete; a faixa só empurrava a barra de etapas.
  // Com cupom no carrinho a conta é produtos menos o desconto, que só o
  // carrinho sabe: aqui a barra diria "desbloqueado" sem o servidor dar.
  const showFreeShippingBar = hasFreeShipping && count > 0 && !hasCoupon && !pathname.startsWith('/checkout');

  const isDark = false; // hero is now light, header stays light always

  return (
    <>
      {/* ── Topbar ──────────────────────────────────────────────── */}
      {christmas ? (
        // Natal: a mesma faixa de sempre, com a contagem para o Natal na
        // frente do aviso da loja. No celular não cabem as duas frases: fica
        // o aviso da loja (pausa nas vendas, frete), que é o que muda a compra.
        // aside: a faixa fica fora do cabeçalho e, sem marco, o leitor de tela
        // (e o axe) a deixavam solta na página.
        <aside
          aria-label="Aviso da loja"
          className="theme-locked truncate bg-ink px-4 py-2 text-center text-[10px] font-medium tracking-[0.22em] text-paper/55 uppercase"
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
            className="theme-locked bg-ink py-2 text-center text-[10px] font-medium tracking-[0.22em] text-paper/55 uppercase"
          >
            {topbarText}
          </aside>
        )
      )}

      {/* ── Main header ─────────────────────────────────────────── */}
      {/* Sempre a mesma borda: antes, ao rolar, a borda (1 px de altura)
          virava sombra (0 px), o cabeçalho encolhia e a página inteira dava
          um tranco de 1 px no começo de toda rolagem. */}
      <header className="bg-paper border-mist sticky top-0 z-40 border-b">
        <div className="container-shop flex h-[60px] items-center">
          {/* Mobile hamburger */}
          <button
            type="button"
            className={`-ml-3 flex h-11 w-11 items-center justify-center rounded-full transition-[color,transform] duration-150 active:scale-90 md:hidden ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:text-ink'}`}
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menu"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
          >
            <svg
              aria-hidden="true"
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M3 7h18M3 12h18M3 17h18" />
            </svg>
          </button>

          {/* Logo */}
          <NavLink href="/" className="relative mr-auto shrink-0 md:mr-0">
            <BrandLogo alt="Mikma Lençóis – início" className="h-8 w-auto object-contain" />
          </NavLink>

          {/* Desktop nav, right next to the logo */}
          {/* Com a busca aberta o menu sai do fluxo (antes só ficava invisível,
              ocupando espaço, e empurrava carrinho e conta pra fora da tela). */}
          <nav
            aria-label="Principal"
            className={`ml-6 hidden items-center gap-6 lg:ml-8 lg:gap-9 ${searchOpen ? '' : 'md:flex'}`}
          >
            {NAV_LINKS.map(({ href, label }) => (
              <NavLink
                key={href}
                href={href}
                className={`relative pb-0.5 text-[13px] font-medium tracking-[0.01em] whitespace-nowrap transition-colors duration-150
                  after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:bg-clay after:transition-transform after:duration-200 after:ease-out
                  ${
                    pathname.startsWith(href)
                      ? `${isDark ? 'text-paper' : 'text-ink'} after:scale-x-100`
                      : `${isDark ? 'text-paper/50 hover:text-paper' : 'text-mid hover:text-ink'} after:scale-x-0 hover:after:scale-x-100`
                  }`}
              >
                {label}
              </NavLink>
            ))}
          </nav>

          {/* Search inline */}
          <div
            inert={!searchOpen}
            className={`mx-6 hidden min-w-0 flex-1 items-center lg:mx-8 ${searchOpen ? 'animate-fade-in md:flex' : ''}`}
          >
            <div ref={searchBoxRef} className="relative flex-1">
              <form
                onSubmit={handleSearch}
                className="border flex h-10 flex-1 items-center gap-2.5 rounded-full border-transparent bg-warm/70 px-4 transition-colors focus-within:border-mist-d focus-within:bg-paper"
              >
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className="shrink-0 text-faint"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape') closeSearch();
                  }}
                  placeholder="Buscar produtos, categorias…"
                  aria-label="Buscar produtos"
                  // Sem o histórico do navegador por cima das sugestões.
                  autoComplete="off"
                  enterKeyHint="search"
                  // O X do próprio navegador aparecia ao lado do "Limpar busca": dois X.
                  className="flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchRef.current?.focus();
                    }}
                    aria-label="Limpar busca"
                    className="-mr-1.5 flex h-7 w-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink"
                  >
                    <svg
                      aria-hidden="true"
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M18 6L6 18M6 6l12 12" />
                    </svg>
                  </button>
                )}
                <button type="submit" className="sr-only">
                  Buscar
                </button>
              </form>
              {searchOpen && (
                <SearchSuggestions
                  query={query}
                  onPick={() => {
                    setSearchOpen(false);
                    setQuery('');
                  }}
                  className="border border-mist bg-paper absolute top-12 right-0 left-0 z-50 animate-fade-in overflow-hidden rounded-2xl shadow-[0_18px_40px_-20px_rgba(30,18,8,0.35)]"
                />
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="ml-auto flex items-center gap-0.5">
            {/* Search */}
            <button
              ref={searchButtonRef}
              type="button"
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-[color,background-color,transform] duration-150 active:scale-90 ${isDark ? 'text-paper/50 hover:text-paper' : 'text-mid hover:bg-warm hover:text-ink'}`}
              onClick={onSearchButton}
              aria-label={searchOpen ? 'Fechar busca' : 'Buscar'}
              aria-expanded={searchOpen}
            >
              {/* Lupa e X no mesmo lugar, trocando com fade e um quarto de
                  volta (antes um sumia e o outro aparecia de estalo). Com
                  "menos movimento", só o fade. */}
              <span
                aria-hidden="true"
                className="grid place-items-center [&>svg]:col-start-1 [&>svg]:row-start-1 [&>svg]:transition-[opacity,rotate] [&>svg]:duration-micro [&>svg]:ease-standard"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className={searchOpen ? 'rotate-0 opacity-100' : '-rotate-90 opacity-0 motion-reduce:rotate-0'}
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className={searchOpen ? 'rotate-90 opacity-0 motion-reduce:rotate-0' : 'rotate-0 opacity-100'}
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
              </span>
            </button>

            {/* Auth */}
            {authLoading ? (
              // Evita o flash de "Entrar/Cadastrar" antes do Firebase confirmar
              // a sessão já logada (leva uns instantes, mesmo com cache local).
              <div className="hidden h-[30px] w-[92px] md:block" aria-hidden />
            ) : user ? (
              <>
                {(user.role === 'seller' || user.role === 'admin') && (
                  <NavLink
                    href="/painel"
                    className={`border mr-1 hidden h-8 items-center rounded-full px-3 text-[12px] font-medium transition-colors md:inline-flex ${isDark ? 'border-paper/20 text-paper/70 hover:bg-paper/10 hover:text-paper' : 'border-mist text-mid hover:bg-warm hover:text-ink'}`}
                  >
                    Painel
                  </NavLink>
                )}
                {/* Pílula com a inicial: leva pra área do cliente (o "Sair"
                    fica lá e no menu, longe de um clique sem querer). */}
                <NavLink
                  href="/conta"
                  aria-label="Minha conta"
                  className={`border mr-1 hidden h-9 items-center gap-2 rounded-full pr-3.5 pl-1 transition-colors md:inline-flex ${isDark ? 'border-paper/20 text-paper hover:bg-paper/10' : 'border-mist text-ink hover:border-mist-d hover:bg-warm'}`}
                >
                  <span
                    aria-hidden="true"
                    className="font-display flex h-7 w-7 items-center justify-center rounded-full bg-clay text-[0.95rem] text-paper"
                  >
                    {(user.displayName || user.email || '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="max-w-[110px] truncate text-[13px] font-medium">
                    {user.displayName?.split(' ')[0] || 'Conta'}
                  </span>
                </NavLink>
              </>
            ) : (
              <>
                <NavLink
                  href="/entrar"
                  onClick={rememberHere}
                  className={`hidden rounded-full px-3 py-1.5 text-[13px] transition-colors md:block ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:text-ink'}`}
                >
                  Entrar
                </NavLink>
                <NavLink
                  href="/cadastro"
                  onClick={rememberHere}
                  className={`mr-1 ml-1 hidden h-9 items-center rounded-full px-4 text-[13px] font-medium transition-colors md:inline-flex ${isDark ? 'border border-paper/30 text-paper hover:bg-paper/10' : 'border border-ink/20 text-ink hover:bg-warm'}`}
                >
                  Cadastrar
                </NavLink>
              </>
            )}

            {/* Tema: no celular fica dentro do menu (a barra ficava com 5 ícones). */}
            <div className="hidden md:block">
              <ThemeToggle />
            </div>

            {/* Favoritos */}
            {user && (
              <NavLink
                href="/favoritos"
                className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:bg-warm hover:text-ink'}`}
                aria-label="Favoritos"
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z" />
                </svg>
              </NavLink>
            )}

            {/* Cart. A página do carrinho leva o SDK do Firestore (~170 KB
                comprimidos): pré-carregada em toda página pelo link, entrava
                no carregamento de quem nem abre o carrinho. Com item no
                carrinho, pré-carrega como antes; sem, só quando a pessoa
                aponta, foca ou toca no ícone. */}
            <NavLink
              href="/carrinho"
              prefetch={count > 0 ? null : false}
              onMouseEnter={() => router.prefetch('/carrinho')}
              onFocus={() => router.prefetch('/carrinho')}
              onTouchStart={() => router.prefetch('/carrinho')}
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:bg-warm hover:text-ink'}`}
              aria-label={count > 0 ? `Carrinho, ${count} ${count === 1 ? 'item' : 'itens'}` : 'Carrinho'}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 2 3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 01-8 0" />
              </svg>
              {count > 0 && (
                <span
                  key={count}
                  className="animate-badge-bump absolute top-0 right-0 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-clay px-[4px] text-[9px] leading-none font-bold text-paper ring-2 ring-paper"
                >
                  {count > 9 ? '9+' : count}
                </span>
              )}
            </NavLink>
          </div>
        </div>

        {/* Free shipping progress bar */}
        {showFreeShippingBar && (
          <div className="border-t border-mist/60 bg-warm/50">
            <div className="container-shop flex items-center gap-3 py-1.5">
              {/* A barra anda por transform (não pela largura): sem refazer o layout a cada item. */}
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-mist">
                <div
                  className="h-full w-full -translate-x-[var(--w)] rounded-full bg-clay transition-transform duration-500 ease-out motion-reduce:transition-none"
                  style={{ '--w': `${100 - progress}%` } as React.CSSProperties}
                />
              </div>
              <span className="shrink-0 text-[10px] font-medium text-mid">
                {freeShippingUnlocked ? (
                  <span className="flex items-center gap-1 font-semibold text-clay">
                    <svg
                      aria-hidden="true"
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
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
        )}

        {christmas && <LinhaDeLuzes />}
      </header>

      {/* ── Mobile drawer ──────────────────────────────────────────── */}
      {drawer.mounted && (
        <div
          className="overlay-backdrop fixed inset-0 z-50"
          data-state={drawer.state}
          onClick={() => setMenuOpen(false)}
        >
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
                <svg
                  aria-hidden="true"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Search mobile */}
            <div className="border-mist border-b px-4 py-3">
              <form
                onSubmit={handleSearch}
                className="border bg-paper flex h-11 items-center gap-2 rounded-full border-mist-d px-4 transition-colors duration-150 focus-within:border-ink"
              >
                <svg
                  aria-hidden="true"
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  className="shrink-0 text-faint"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                <input
                  ref={mobileSearchRef}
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
                className="-mx-4 mt-2"
              />
            </div>

            {/* Links principais em tipo de título, cada um numa linha com
                seta; conta e atalhos ficam embaixo, menores. Antes era uma
                lista de texto 15px solta num painel quase vazio. */}
            <nav aria-label="Menu" className="flex flex-1 scroll-fade-y flex-col overflow-y-auto">
              <ul className="px-5 pt-2">
                {NAV_LINKS.map(({ href, label }, i) => {
                  const active = pathname.startsWith(href);
                  return (
                    <li
                      key={href}
                      className="border-mist animate-drawer-item border-b"
                      style={{ animationDelay: `${70 + i * 40}ms` }}
                    >
                      <NavLink
                        href={href}
                        aria-current={active ? 'page' : undefined}
                        className={`font-display group flex items-center justify-between py-4 text-[1.6rem] leading-none tracking-[-0.01em] transition-colors ${active ? 'text-clay' : 'text-ink hover:text-clay'}`}
                      >
                        {label}
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className={`shrink-0 transition-[transform,color] duration-200 group-hover:translate-x-0.5 ${active ? 'text-clay' : 'text-faint'}`}
                        >
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>

              {/* Atalho direto para cada categoria (antes eram dois toques:
                  Produtos e depois o filtro). */}
              <div
                className="animate-drawer-item px-5 pt-5"
                style={{ animationDelay: `${70 + NAV_LINKS.length * 40}ms` }}
              >
                <p className="mb-2.5 text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Categorias</p>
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
                style={{ animationDelay: `${70 + NAV_LINKS.length * 40}ms` }}
              >
                {authLoading ? null : user ? (
                  <>
                    <p className="mb-2 text-[10px] font-bold tracking-[0.18em] text-faint uppercase">Sua conta</p>
                    <NavLink href="/conta" className="py-2 text-[15px] text-ink transition-colors hover:text-clay">
                      Minha conta
                    </NavLink>
                    <NavLink
                      href="/conta/pedidos"
                      className="py-2 text-[15px] text-ink transition-colors hover:text-clay"
                    >
                      Meus pedidos
                    </NavLink>
                    <NavLink href="/favoritos" className="py-2 text-[15px] text-ink transition-colors hover:text-clay">
                      Favoritos
                    </NavLink>
                    {(user.role === 'seller' || user.role === 'admin') && (
                      <NavLink href="/painel" className="py-2 text-[15px] text-ink transition-colors hover:text-clay">
                        Painel
                      </NavLink>
                    )}
                    <button
                      onClick={logout}
                      className="py-2 text-left text-[15px] text-faint transition-colors hover:text-ink"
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
                        className="mb-2 py-2 text-[15px] text-ink transition-colors hover:text-clay"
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
                      <NavLink
                        href="/cadastro"
                        onClick={rememberHere}
                        className="btn-clay justify-center py-3 text-[13px]"
                      >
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
              <p className="text-[10px] tracking-[0.18em] text-faint uppercase">Blumenau · SC · Brasil</p>
              <ThemeToggle />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
