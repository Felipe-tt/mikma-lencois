'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';

import { useOverlayBehavior } from '@/lib/hooks/useOverlay';
import { usePrefetchAfterScreen } from '@/lib/hooks/usePrefetchAfterScreen';

import { NotificationBell } from './NotificationBell';
import { PanelSidebar, NAV, TABBAR_NAV, useUnreadConversations, unreadLabel } from './PanelSidebar';

// Gesto de abrir o menu arrastando da esquerda para a direita, de
// qualquer ponto da tela (a borda de 24px de antes brigava com o "voltar"
// do Android e do iPhone e quase nunca funcionava). Para contar como
// intencional: andar pelo menos 70px na horizontal, bem mais na
// horizontal que na vertical (não é rolagem) e num gesto rápido.
const SWIPE_MIN_DX = 70;
const SWIPE_RATIO = 2;
const SWIPE_MAX_MS = 700;

// Começou em algo que já arrasta de lado (carrossel, tabela larga, campo
// de texto, mapa): o gesto é dele, não do menu.
function startsInHorizontalScroller(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.closest('input, textarea, select, [contenteditable="true"], [data-no-swipe], [data-nav-editing]')) {
      return true;
    }
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Topo, menus e barra de baixo do painel. `ready` só vem depois de o login
 * confirmar que é da equipe: antes disso a moldura aparece, mas nada nela
 * consulta o banco (selo de mensagens, sino, ordem salva do menu).
 */
export function PanelSidebarWrapper({ children, ready }: { children: React.ReactNode; ready: boolean }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const drawerRef = useRef<HTMLDivElement>(null);
  const unread = useUnreadConversations(ready);
  // Pré-carga das outras telas só depois que a atual mostrou os dados (ver
  // usePrefetchAfterScreen). `null` é o padrão do Next (pré-carrega quando o
  // link aparece ou recebe o toque); `false` segura até lá.
  const prefetch = usePrefetchAfterScreen(ready, 'painel-conteudo') ? null : false;

  // Trocou de página: fecha o menu (ajuste no render, sem effect).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }
  // Drawer fica sempre montado (desliza com transform); aqui só trava o
  // scroll, fecha com Esc e prende o foco enquanto está aberto.
  useOverlayBehavior({ active: open, onClose: () => setOpen(false), panelRef: drawerRef });

  // Swipe no celular: fechado, arrastar para a direita abre; aberto,
  // arrastar para a esquerda fecha. Ver SWIPE_* acima.
  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;

    function onTouchStart(e: TouchEvent) {
      start = null;
      if (e.touches.length !== 1 || window.innerWidth >= 1024) return;
      if (startsInHorizontalScroller(e.target)) return;
      // Outra janela (modal, confirmação) aberta por cima do painel.
      if (!open && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, t: performance.now() };
    }

    function onTouchEnd(e: TouchEvent) {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const quick = performance.now() - start.t <= SWIPE_MAX_MS;
      start = null;
      if (!quick || Math.abs(dx) < SWIPE_MIN_DX || Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return;
      if (!open && dx > 0) setOpen(true);
      if (open && dx < 0) setOpen(false);
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [open]);

  // Teclado aberto no celular: a barra de baixo some enquanto um campo de
  // texto tem foco. Com o teclado, topo + barra de salvar + barra de baixo
  // ocupavam ~40% da tela e sobrava pouco espaço pro formulário.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isTextField = (el: Element | null) => {
      if (!el) return false;
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
      if (el instanceof HTMLInputElement) {
        return ![
          'checkbox',
          'radio',
          'button',
          'submit',
          'reset',
          'range',
          'color',
          'file',
          'image',
          'hidden',
        ].includes(el.type);
      }
      return (el as HTMLElement).isContentEditable === true;
    };
    let frame = 0;
    // Espera um quadro no focusout: pular de um campo pro outro não pode
    // fazer a barra piscar.
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTyping(isTextField(document.activeElement)));
    };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
    };
  }, []);

  // Título vem da lista completa (antes só da barra inferior, e Cupons,
  // Trocas etc. apareciam como "Painel").
  const isActive = (n: { href: string; exact?: boolean }) =>
    n.exact ? pathname === n.href : pathname.startsWith(n.href);
  const currentTitle = NAV.find(isActive)?.label ?? 'Painel';
  // Rotas fora da barra inferior marcam o "Mais" como ativo.
  const moreActive = !TABBAR_NAV.some(isActive);

  return (
    <div className="painel-scope flex min-h-screen bg-warm" data-typing={typing ? '' : undefined}>
      {/* Atalho de teclado, como na loja: no computador o primeiro Tab
          passava pelos 12 links do menu lateral antes de chegar na tela. */}
      <a
        href="#painel-conteudo"
        data-no-print
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-full focus:bg-ink focus:px-5 focus:py-2.5 focus:text-[13px] focus:font-medium focus:text-paper"
      >
        Pular para o conteúdo
      </a>
      {/* Sidebar desktop */}
      <div data-no-print className="sticky top-0 hidden h-screen self-start overflow-hidden lg:block">
        <PanelSidebar ready={ready} unreadCount={unread} prefetch={prefetch} />
      </div>

      {/* Overlay mobile */}
      <div
        data-no-print
        aria-hidden
        data-state={open ? 'open' : 'closed'}
        className={`overlay-backdrop fixed inset-0 z-40 lg:hidden ${open ? '' : 'pointer-events-none'}`}
        onClick={() => setOpen(false)}
      />

      {/* Drawer mobile */}
      <div
        ref={drawerRef}
        id="painel-menu"
        data-no-print
        tabIndex={-1}
        role="dialog"
        aria-modal={open}
        aria-label="Menu do painel"
        inert={!open}
        data-variant="drawer-left"
        data-state={open ? 'open' : 'closed'}
        className="overlay-panel fixed top-0 left-0 z-50 h-full overflow-hidden rounded-r-3xl shadow-modal lg:hidden"
      >
        <PanelSidebar ready={ready} onClose={() => setOpen(false)} unreadCount={unread} prefetch={prefetch} />
      </div>

      {/* Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topo do celular: só o nome da tela e o sino. O botão de três
            risquinhos daqui abria o mesmo menu do "Menu" da barra de baixo:
            dois botões iguais em lugares diferentes confundiam. */}
        <header data-no-print className="panel-topbar flex h-14 items-center gap-3 px-5 lg:hidden">
          <span className="font-display text-lg text-ink">{currentTitle}</span>
          <div className="ml-auto">
            <NotificationBell enabled={ready} />
          </div>
        </header>

        {/* overflow-x-clip e não overflow-y-auto: o documento é que rola, e
            um main com overflow virava o contêiner das barras "sticky"
            (Confirmar venda, Salvar contagem), que por isso nunca grudavam.
            O clip só corta sobra horizontal sem criar contêiner de rolagem. */}
        <main
          id="painel-conteudo"
          tabIndex={-1}
          className="flex-1 animate-fade-in overflow-x-clip p-5 pb-[calc(var(--panel-tabbar-h)+env(safe-area-inset-bottom)+1rem)] focus:outline-none sm:p-8 lg:pb-8"
        >
          {children}
        </main>

        {/* Barra inferior mobile — navegação tipo app nativo. Some (com fade)
            quando o drawer está aberto, senão fica "por cima" do overlay e
            parece que há dois menus ao mesmo tempo. */}
        <nav
          data-no-print
          aria-label="Navegação principal"
          inert={open}
          className={`panel-tabbar transition-[opacity,translate] duration-200 lg:hidden ${open ? 'pointer-events-none translate-y-3 opacity-0' : ''}`}
        >
          {/* Ícone sempre com o nome embaixo, em letra legível. A aba atual
                ganha um fundo atrás do ícone (antes era só a cor e um ponto de
                4px, difícil de notar). */}
          {TABBAR_NAV.map(({ href, label, exact, Icon }) => {
            const active = isActive({ href, exact });
            const badge = href === '/painel/mensagens' && unread > 0 ? unreadLabel(unread) : null;
            return (
              <Link
                key={href}
                href={href}
                prefetch={prefetch}
                aria-current={active ? 'page' : undefined}
                className={`panel-tabbar-item ${active ? 'is-active' : ''}`}
              >
                <TabIcon badge={badge}>
                  <Icon size={21} />
                </TabIcon>
                <span className="panel-tabbar-label text-[0.6875rem] whitespace-nowrap min-[360px]:text-[0.8125rem]">
                  {label}
                  {badge && <span className="sr-only">, {badge} não lidas</span>}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className={`panel-tabbar-item ${moreActive ? 'is-active' : ''}`}
            aria-label={moreActive ? `Menu, agora em ${currentTitle}` : 'Menu'}
            aria-expanded={open}
            aria-controls="painel-menu"
          >
            <TabIcon badge={null}>
              <svg
                aria-hidden="true"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </TabIcon>
            {/* Sempre "Menu": o nome da tela atual não cabia aqui
                  ("Configurações", "Manutenção" saíam cortados no celular de
                  360px). Fora da barra (Trocas, Cupons...) o Menu fica aceso e
                  o nome da tela já está grande no topo. */}
            <span className="panel-tabbar-label text-[0.6875rem] whitespace-nowrap min-[360px]:text-[0.8125rem]">
              Menu
            </span>
          </button>
        </nav>
      </div>
    </div>
  );
}

/** Ícone da barra de baixo, com fundo na aba atual e selo de contagem. */
function TabIcon({ badge, children }: { badge: string | null; children: React.ReactNode }) {
  return (
    <span className="panel-tabbar-icon">
      {children}
      {badge && (
        <span
          aria-hidden="true"
          className="absolute -top-1 right-1 min-w-5 rounded-full bg-clay px-1 py-0.5 text-center text-[13px] leading-none font-bold text-paper ring-2 ring-paper sm:text-[12px]"
        >
          {badge}
        </span>
      )}
    </span>
  );
}
