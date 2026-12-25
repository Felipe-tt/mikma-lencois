'use client';
import { collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/components/providers/AuthContext';
import {
  IconHome,
  IconOrders,
  IconMessages,
  IconProducts,
  IconInventory,
  IconReports,
  IconCoupons,
  IconSettings,
  IconMaintenance,
  IconExchange,
  IconStar,
  IconShield,
} from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { vibrate } from '@/lib/shared/haptics';
import { applyNavOrder, moveItem } from '@/lib/staff/navOrder';
import { getStaffPrefs, setStaffPref } from '@/lib/staff/staffPrefs';

import { NotificationBell } from './NotificationBell';

// Segurar um item do menu por 2s entra no modo de reorganizar; aí é só
// arrastar para cima ou para baixo. A ordem fica salva na conta (vale em
// qualquer aparelho). Mexer o dedo antes dos 2s é rolagem normal.
const HOLD_MS = 2000;
const MOVE_TOLERANCE = 8;
/** Acima disso o selo mostra "99+". */
const UNREAD_MAX = 99;

export const NAV = [
  { href: '/painel', label: 'Início', desc: 'Resumo da loja', exact: true, Icon: IconHome },
  { href: '/painel/pedidos', label: 'Pedidos', desc: 'Ver e separar pedidos', Icon: IconOrders },
  { href: '/painel/trocas', label: 'Trocas', desc: 'Trocas e devoluções', Icon: IconExchange },
  { href: '/painel/mensagens', label: 'Mensagens', desc: 'Conversas com clientes', Icon: IconMessages },
  { href: '/painel/produtos', label: 'Produtos', desc: 'Cadastrar e editar', Icon: IconProducts },
  { href: '/painel/estoque', label: 'Estoque', desc: 'Quantidades disponíveis', Icon: IconInventory },
  { href: '/painel/relatorios', label: 'Relatórios', desc: 'Vendas e faturamento', Icon: IconReports },
  { href: '/painel/cupons', label: 'Cupons', desc: 'Descontos para clientes', Icon: IconCoupons },
  { href: '/painel/configuracoes', label: 'Configurações', desc: 'Textos e informações', Icon: IconSettings },
  { href: '/painel/manutencao', label: 'Manutenção', desc: 'Controle de acesso ao site', Icon: IconMaintenance },
  { href: '/painel/avaliacoes', label: 'Avaliações', desc: 'Aprovar o que clientes dizem', Icon: IconStar },
  { href: '/painel/seguranca', label: 'Segurança', desc: 'Verificação em duas etapas', Icon: IconShield },
];

// Itens que ficam na barra inferior do mobile (os mais usados no dia a
// dia) — o resto continua acessível pelo drawer. Ver PainelSidebarWrapper.
export const TABBAR_NAV = [NAV[0], NAV[1], NAV[3], NAV[4], NAV[5]];

/**
 * Conversas não lidas, para o selo de Mensagens. Uma escuta só, no
 * PainelSidebarWrapper, repassada ao menu do computador, ao menu do celular
 * e à barra de baixo (antes cada menu abria a sua e a barra de baixo não
 * mostrava nada: mensagem nova passava despercebida no celular).
 */
export function useUnreadConversations(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    // Se falhar, some o selinho e nada mais. Com teto: o menu está em toda
    // tela do painel, e e-mail que ninguém abre (spam) fazia cada abertura
    // ler todas as não lidas.
    return onSnapshot(
      query(collection(db, 'conversations'), where('unread', '==', true), limit(UNREAD_MAX + 1)),
      snap => setCount(snap.size),
      err => console.error('[PainelSidebar] contador de mensagens:', err),
    );
  }, []);
  return count;
}

/** "3", ou "99+" acima do teto. */
export function unreadLabel(count: number): string {
  return count > UNREAD_MAX ? `${UNREAD_MAX}+` : String(count);
}

export function PainelSidebar({ onClose, unreadCount = 0 }: { onClose?: () => void; unreadCount?: number } = {}) {
  const pathname = usePathname();
  const { logout, user } = useAuth();
  const uid = user?.uid;

  const [order, setOrder] = useState<string[] | null>(null);
  const items = useMemo(() => applyNavOrder(NAV, order), [order]);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const [editing, setEditing] = useState(false);
  const [dragHref, setDragHref] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const dragging = useRef(false);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    getStaffPrefs(uid)
      .then(p => {
        if (alive && Array.isArray(p.navOrder)) setOrder(p.navOrder);
      })
      .catch(() => {
        /* sem preferência: ordem padrão */
      });
    return () => {
      alive = false;
    };
  }, [uid]);

  const save = useCallback(
    (hrefs: string[] | null) => {
      if (uid) setStaffPref(uid, 'navOrder', hrefs ?? []).catch(() => {});
    },
    [uid],
  );

  const startDrag = useCallback((href: string, el: HTMLElement, pointerId: number) => {
    dragging.current = true;
    suppressClick.current = true;
    setDragHref(href);
    try {
      el.setPointerCapture(pointerId);
    } catch {
      /* ponteiro já solto */
    }
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLLIElement>, href: string) {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const { pointerId } = e;
    if (editing) {
      startDrag(href, el, pointerId);
      return;
    }
    press.current = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        press.current = null;
        setEditing(true);
        vibrate(30);
        startDrag(href, el, pointerId);
      }, HOLD_MS),
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLLIElement>) {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE) {
      clearTimeout(p.timer);
      press.current = null;
    }
    if (!dragging.current || !dragHref || !listRef.current) return;
    // Posição alvo: o primeiro item cuja metade está abaixo do dedo.
    const rows = Array.from(listRef.current.children) as HTMLElement[];
    let to = rows.length - 1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    const list = itemsRef.current;
    const from = list.findIndex(i => i.href === dragHref);
    if (from === -1 || from === to) return;
    setOrder(moveItem(list, from, to).map(i => i.href));
  }

  function endPress() {
    if (press.current) {
      clearTimeout(press.current.timer);
      press.current = null;
    }
    if (!dragging.current) return;
    dragging.current = false;
    setDragHref(null);
    save(itemsRef.current.map(i => i.href));
  }

  // Arrastando com o dedo: impede a página de rolar junto (o touchmove
  // precisa ser não passivo para o preventDefault valer).
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault();
    };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);

  return (
    <aside aria-label="Menu do painel" className="bg-paper flex h-full w-64 shrink-0 flex-col border-r border-mist/70">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between px-4">
        {/* <a> normal (não <Link>) de propósito: sair do painel precisa de
            um reload de página completo, não uma navegação client-side do
            Next.js. Se o site estiver em manutenção e o cookie de bypass
            do staff (__session) tiver expirado ou perdido o valor nesse
            instante, o middleware redireciona pra /manutencao — só que
            durante uma navegação client-side (<Link>) o App Router às
            vezes não segue esse redirect corretamente, deixando a pessoa
            "presa" na tela do painel sem nenhum erro visível. Um <a>
            força reload completo, o navegador sempre respeita o redirect
            do middleware, então na pior das hipóteses cai em /manutencao
            (nunca fica parado sem reação). */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="-ml-2 flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors hover:bg-warm">
          <BrandLogo alt="Mikma" className="h-7 w-auto object-contain" />
          <div className="h-4 w-px bg-mist" />
          <span className="text-[15px] font-semibold text-clay lg:text-[14px]">Painel</span>
        </a>
        <span className="flex items-center">
          <NotificationBell />
          {/* No celular: um jeito visível de fechar, além de tocar fora ou arrastar. */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar menu"
              className="-mr-1.5 flex h-10 w-10 items-center justify-center rounded-xl text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </span>
      </div>

      {/* Nav */}
      <nav
        aria-label="Navegação principal"
        data-nav-editing={editing ? '' : undefined}
        className="scrollbar-none flex-1 overflow-y-auto px-3 py-2"
      >
        {editing && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-clay/10 px-3 py-2">
            <span className="text-[13px] font-medium text-ink lg:text-[12px]">Arraste para mudar a ordem</span>
            <span className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  setOrder(null);
                  save(null);
                }}
                className="rounded-lg px-2 py-1 text-[15px] text-mid hover:bg-warm lg:text-[12px]"
              >
                Padrão
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-lg bg-ink px-2.5 py-1 text-[15px] font-semibold text-paper lg:text-[12px]"
              >
                Pronto
              </button>
            </span>
          </div>
        )}
        <ul ref={listRef} className="flex flex-col gap-1">
          {items.map(({ href, label, desc, exact, Icon }) => {
            const active = exact ? pathname === href : pathname.startsWith(href);
            const isDragged = dragHref === href;
            return (
              <li
                key={href}
                onPointerDown={e => onPointerDown(e, href)}
                onPointerMove={onPointerMove}
                onPointerUp={endPress}
                onPointerCancel={endPress}
                onContextMenu={e => e.preventDefault()}
                className={`rounded-xl transition-[transform,box-shadow] duration-150 select-none [-webkit-touch-callout:none] ${
                  editing ? 'cursor-grab touch-none' : ''
                } ${isDragged ? 'bg-paper relative z-10 scale-[1.03] cursor-grabbing shadow-lg' : ''}`}
              >
                <Link
                  href={href}
                  draggable={false}
                  onClick={e => {
                    if (editing || suppressClick.current) {
                      e.preventDefault();
                      suppressClick.current = false;
                      return;
                    }
                    onClose?.();
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`panel-nav-item ${active ? 'is-active' : ''}`}
                >
                  {/* No celular, letra e ícone maiores: quem usa lê sem óculos de
                      perto. No computador fica como era, senão os 12 itens não
                      cabem em notebook de tela baixa. */}
                  <span
                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors lg:h-8 lg:w-8 ${
                      active ? 'bg-clay/15 text-clay' : 'text-mid'
                    }`}
                  >
                    <Icon size={18} className="lg:size-[15px]" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 lg:gap-0">
                    <span className="flex items-center gap-2 text-[15px] leading-tight font-semibold lg:text-[13px]">
                      {label}
                      {href === '/painel/mensagens' && unreadCount > 0 && (
                        <span className="rounded-full bg-clay px-1.5 py-0.5 text-[13px] leading-none font-bold text-paper lg:text-[12px]">
                          {unreadLabel(unreadCount)}
                          <span className="sr-only"> não lidas</span>
                        </span>
                      )}
                    </span>
                    <span className="truncate text-[13px] leading-tight text-mid lg:text-[12px] lg:text-faint">
                      {desc}
                    </span>
                  </span>
                  {editing && (
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      className="shrink-0 text-faint"
                    >
                      <path d="M4 8h16M4 16h16" />
                    </svg>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer. No desktop fica em duas linhas curtas: com a caixa do
          e-mail e um botão por linha, o rodapé cobria o último item do menu
          (Segurança) em telas de 900px de altura. */}
      <div className="space-y-1 border-mist/70 px-3 pt-2 pb-4 lg:border-t lg:pb-3">
        <div className="mb-2 rounded-xl bg-warm/60 px-3 py-2.5 lg:mb-1 lg:flex lg:items-baseline lg:gap-1 lg:bg-transparent lg:px-3 lg:py-1">
          <p className="mb-0.5 shrink-0 text-[13px] text-faint lg:mb-0 lg:text-[12px]">Você entrou como</p>
          <p className="truncate text-[13px] font-medium text-ink lg:text-[12px]" title={user?.email ?? undefined}>
            {user?.email}
          </p>
        </div>
        <div className="space-y-1 lg:grid lg:grid-cols-2 lg:gap-1 lg:space-y-0">
          {/* <a> normal, não <Link>, mesmo motivo do logo acima. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="flex min-h-12 items-center gap-2.5 rounded-xl px-3 py-2 text-[15px] text-mid transition-colors hover:bg-warm hover:text-ink lg:min-h-10 lg:gap-2 lg:text-[12px]"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              className="lg:size-3"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            Ver loja
          </a>
          <button
            type="button"
            onClick={logout}
            className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[15px] text-mid transition-colors hover:bg-red-50 hover:text-red-500 lg:min-h-10 lg:gap-2 lg:px-2 lg:text-[12px] lg:whitespace-nowrap dark:hover:bg-red-500/10"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              className="lg:size-3"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Sair da conta
          </button>
        </div>
      </div>
    </aside>
  );
}
