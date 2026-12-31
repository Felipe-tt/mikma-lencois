'use client';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';

import { loadCart } from '@/app/(shop)/carrinho/loadCart';
import { BrandLogo } from '@/components/BrandLogo';
import { LightString } from '@/components/christmas/ChristmasDecor';
import { useWhatsApp } from '@/components/contact/WhatsApp';
import { useAuth } from '@/components/providers/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import { IconProducts, IconSearch, IconClose, IconHeart } from '@/components/ui/Icon';
import { startNavigation } from '@/components/ui/NavigationProgress';
import { NavLink } from '@/components/ui/NavLink';
import { WithPathname } from '@/components/ui/Pathname';
import { setReturnTo } from '@/lib/auth/returnTo';
import { warmCatalog } from '@/lib/catalog/catalog.client';
import { useCartCount } from '@/lib/hooks/useCartCount';
import { useCartTotal } from '@/lib/hooks/useCartTotal';
import { useNow } from '@/lib/hooks/useClientOnly';
import { useOverlay } from '@/lib/hooks/useOverlay';

import { cartBadgeText, cartLabel } from './cartBadge';
import {
  FreeShippingProgress,
  HeaderDrawer,
  HeaderTopbar,
  MobileAccountLink,
  NAV_LINKS,
  SearchSuggestions,
} from './HeaderParts';

interface Props {
  topbarText?: string;
  freeShippingThresholdCents?: number;
  christmas?: boolean;
}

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
  // Item na sacola: o carrinho completo baixa antes do toque.
  const hasItems = count > 0;
  useEffect(() => {
    if (hasItems) void loadCart().catch(() => {});
  }, [hasItems]);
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
      <HeaderTopbar christmas={christmas} topbarText={topbarText} now={now} />

      {/* ── Main header ─────────────────────────────────────────── */}
      {/* Sempre a mesma borda: antes, ao rolar, a borda (1 px de altura)
          virava sombra (0 px), o cabeçalho encolhia e a página inteira dava
          um tranco de 1 px no começo de toda rolagem. */}
      <header className="bg-paper border-mist sticky top-0 z-40 border-b">
        <div className="container-shop flex h-[60px] items-center">
          {/* Mobile hamburger */}
          <button
            type="button"
            className={`-ml-3 flex h-11 w-11 items-center justify-center rounded-full transition-[color,scale] duration-150 active:scale-90 md:hidden ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:text-ink'}`}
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
            className={`ml-4 hidden items-center gap-4 lg:ml-8 lg:gap-9 ${searchOpen ? '' : 'md:flex'}`}
          >
            {NAV_LINKS.map(({ href, label }) => (
              <NavLink
                key={href}
                href={href}
                // Escondido no celular: ali não pré-carrega.
                prefetch={href === '/produtos' ? true : null}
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
                <IconSearch size={14} strokeLinejoin="miter" className="shrink-0 text-faint" />
                <input
                  ref={searchRef}
                  onFocus={warmCatalog}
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
                    <IconClose size={13} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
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
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-[color,background-color,scale] duration-150 active:scale-90 ${isDark ? 'text-paper/50 hover:text-paper' : 'text-mid hover:bg-warm hover:text-ink'}`}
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
                <IconClose
                  size={17}
                  strokeLinejoin="miter"
                  className={searchOpen ? 'rotate-0 opacity-100' : '-rotate-90 opacity-0 motion-reduce:rotate-0'}
                />
                <IconSearch
                  size={17}
                  strokeLinejoin="miter"
                  className={searchOpen ? 'rotate-90 opacity-0 motion-reduce:rotate-0' : 'rotate-0 opacity-100'}
                />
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
                {/* Nome acessível com o texto que aparece (o primeiro nome):
                    só "Minha conta" no aria-label, quem usa comando de voz
                    dizia "Maria" e o leitor não achava o link. */}
                <NavLink
                  href="/conta"
                  className={`border mr-1 hidden h-9 items-center gap-2 rounded-full pr-3.5 pl-1 transition-colors md:inline-flex ${isDark ? 'border-paper/20 text-paper hover:bg-paper/10' : 'border-mist text-ink hover:border-mist-d hover:bg-warm'}`}
                >
                  <span
                    aria-hidden="true"
                    className="font-display flex h-7 w-7 items-center justify-center rounded-full bg-clay text-[0.95rem] text-paper"
                  >
                    {(user.displayName || user.email || '?').trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="sr-only">Minha conta: </span>
                  {/* Equipe no tablet: com o botão Painel do lado, o nome longo
                      deixava a página mais larga que a tela. */}
                  <span
                    className={`truncate text-[13px] font-medium lg:max-w-[110px] ${user.role === 'seller' || user.role === 'admin' ? 'max-w-[56px]' : 'max-w-[110px]'}`}
                  >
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

            <MobileAccountLink user={user} loading={authLoading} rememberHere={rememberHere} />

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
                <IconHeart size={18} strokeWidth={1.7} />
              </NavLink>
            )}

            {/* A página do carrinho é leve; o SDK do Firestore (~170 KB) só
                baixa para quem tem item ou conta (ver carrinho/page.tsx). */}
            <NavLink
              href="/carrinho"
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition-colors ${isDark ? 'text-paper/60 hover:text-paper' : 'text-mid hover:bg-warm hover:text-ink'}`}
              aria-label={cartLabel(count)}
            >
              <IconProducts size={18} strokeWidth={1.7} />
              {count > 0 && (
                <span
                  key={count}
                  className="animate-badge-bump absolute top-0 right-0 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-clay px-[4px] text-[9px] leading-none font-bold text-paper ring-2 ring-paper"
                >
                  {cartBadgeText(count)}
                </span>
              )}
            </NavLink>
          </div>
        </div>

        {/* Free shipping progress bar */}
        {showFreeShippingBar && (
          <FreeShippingProgress progress={progress} remaining={remaining} unlocked={freeShippingUnlocked} />
        )}

        {christmas && <LightString />}
      </header>

      <HeaderDrawer
        drawer={drawer}
        drawerRef={drawerRef}
        setMenuOpen={setMenuOpen}
        handleSearch={handleSearch}
        mobileSearchRef={mobileSearchRef}
        query={query}
        setQuery={setQuery}
        pathname={pathname}
        user={user}
        isGuest={isGuest}
        authLoading={authLoading}
        logout={logout}
        rememberHere={rememberHere}
        waHref={waHref}
      />
    </>
  );
}
