'use client';
import { collection, query, orderBy, limit, onSnapshot, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  IconCard,
  IconMoney,
  IconBox,
  IconTruck,
  IconCheck,
  IconAlert,
  IconBell,
  IconMail,
  IconStar,
} from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { useHydrated } from '@/lib/hooks/useClientOnly';

interface Notification {
  id: string;
  type: string;
  message: string;
  url?: string;
  orderId?: string;
  read: boolean;
  createdAt: { toMillis: () => number } | null;
}

// Mesma paleta pastel usada nos badges de status do pedido (ver
// TIMELINE_TONE em painel/pedidos/[id]/page.tsx e .badge-* em
// globals.css) — fundo suave + ícone colorido, não círculo sólido com
// ícone branco. Mantém as notificações visualmente ligadas ao resto do
// painel em vez de introduzir uma paleta "SaaS genérica" nova.
const NOTIF_STYLE: Record<string, { Icon: React.FC<{ size?: number; className?: string }>; tone: string }> = {
  payment_initiated: { Icon: IconCard, tone: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' },
  new_order: { Icon: IconMoney, tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  low_stock: { Icon: IconBox, tone: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  uber_pickup: { Icon: IconTruck, tone: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300' },
  uber_delivered: {
    Icon: IconCheck,
    tone: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  },
  correios_pickup: { Icon: IconTruck, tone: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300' },
  refund_done: { Icon: IconMoney, tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' },
  uber_problem: { Icon: IconAlert, tone: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' },
  new_review: { Icon: IconStar, tone: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  cancel_request: { Icon: IconAlert, tone: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' },
  email_failed: { Icon: IconAlert, tone: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' },
  new_message: { Icon: IconMail, tone: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' },
};
const NOTIF_STYLE_DEFAULT = { Icon: IconBell, tone: 'bg-warm text-faint' };

function timeAgo(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}

/** enabled: só depois de o login confirmar que é da equipe (antes, nada é lido). */
export function NotificationBell({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  // Fica montado durante a saída (some com fade) e só então desmonta.
  const [present, setPresent] = useState(false);
  if (open && !present) setPresent(true);
  const [shown, setShown] = useState(false);
  if (!open && shown) setShown(false);
  const mounted = useHydrated();
  const [pos, setPos] = useState<{ top: number; left: number; origin: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const q = query(collection(db, 'notifications', 'seller', 'items'), orderBy('createdAt', 'desc'), limit(30));
    // Falha aqui degrada em silêncio de propósito: o sino é um extra no
    // topo do painel, não pode virar erro na cara de quem está no meio
    // de um atendimento. Sem notificação é melhor que painel quebrado.
    return onSnapshot(
      q,
      snap => setItems(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Notification)),
      err => console.error('[NotificationBell] onSnapshot:', err),
    );
  }, [enabled]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const PANEL_WIDTH = 320;
  const MARGIN = 12;

  function computePos() {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    // Tela de 320 px: a caixa encolhe, e a conta tem que usar a largura real.
    const width = Math.min(PANEL_WIDTH, window.innerWidth - 2 * MARGIN);
    const left = Math.min(Math.max(MARGIN, r.right - width), window.innerWidth - width - MARGIN);
    // A caixa cresce a partir do sino, onde quer que ela caiba na tela.
    setPos({ top: r.bottom + 8, left, origin: r.left + r.width / 2 - left });
  }

  // Entrada no quadro seguinte à montagem (a transição precisa do estado
  // fechado antes); saída espera a transição e desmonta.
  useEffect(() => {
    if (open) {
      const raf = requestAnimationFrame(() => {
        setShown(true);
        // O quadro fica no fim da página: sem o foco, o teclado e o leitor de
        // tela tinham que atravessar a tela toda para chegar nele.
        panelRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(raf);
    }
    const t = setTimeout(() => setPresent(false), 160);
    return () => clearTimeout(t);
  }, [open]);

  // Esc fecha e devolve o foco ao sino (antes só um clique fora fechava).
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setOpen(false);
      btnRef.current?.focus();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  function toggleOpen() {
    // Antes de o login confirmar a lista estaria vazia, e "nenhuma
    // notificação" seria mentira.
    if (!enabled) return;
    if (!open) computePos();
    setOpen(o => !o);
  }

  useEffect(() => {
    if (!open) return;
    function onReposition() {
      computePos();
    }
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open]);

  const unread = items.filter(n => !n.read);

  async function handleClick(n: Notification) {
    if (!n.read) {
      updateDoc(doc(db, 'notifications', 'seller', 'items', n.id), { read: true }).catch(() => {});
    }
    setOpen(false);
    // Vários avisos (pedido pago, pagamento em dobro, suspeito) são gravados só
    // com o pedido: tocar neles fechava o sino e não levava a lugar nenhum.
    const url = n.url ?? (n.orderId ? `/painel/pedidos/${n.orderId}` : null);
    if (!url) return;
    if (url.split('?')[0] !== window.location.pathname) {
      router.push(url);
      return;
    }
    // Já está na tela do aviso (Mensagens com outra conversa): ela relê o
    // endereço no popstate. O router não dispara esse evento, e nada mudava.
    window.history.pushState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }

  async function markAllRead() {
    if (unread.length === 0) return;
    const batch = writeBatch(db);
    unread.forEach(n => batch.update(doc(db, 'notifications', 'seller', 'items', n.id), { read: true }));
    await batch.commit().catch(() => {});
  }

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggleOpen}
        aria-label={
          unread.length > 0
            ? // O nome repete o número do selo (9+), senão o leitor de tela fala outro número do que aparece.
              `Notificações, ${unread.length > 9 ? '9+' : unread.length} não lida${unread.length === 1 ? '' : 's'}`
            : 'Notificações'
        }
        aria-expanded={open}
        aria-haspopup="true"
        className="relative flex h-12 w-12 items-center justify-center rounded-xl text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-90 lg:h-10 lg:w-10"
      >
        <IconBell size={17} />
        {unread.length > 0 && (
          <span
            aria-hidden="true"
            key={unread.length}
            className="animate-badge-bump absolute top-1.5 right-1.5 h-[15px] min-w-[15px] rounded-full bg-clay px-[3px] text-center text-[13px] leading-[15px] font-bold text-paper sm:text-[12px] lg:top-0.5 lg:right-0.5"
          >
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      {present &&
        pos &&
        mounted &&
        createPortal(
          <div
            ref={panelRef}
            role="region"
            tabIndex={-1}
            aria-label="Notificações"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: PANEL_WIDTH,
              transformOrigin: `${pos.origin}px 0`,
            }}
            className={`bg-white border z-[100] flex max-h-[70vh] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border-mist/80 shadow-modal transition-[opacity,scale,translate] outline-none dark:bg-warm ${
              shown
                ? 'translate-y-0 scale-100 opacity-100 duration-200 ease-out'
                : 'pointer-events-none -translate-y-1 scale-95 opacity-0 duration-150 ease-in motion-reduce:translate-y-0 motion-reduce:scale-100'
            }`}
          >
            <div className="border-mist flex items-center justify-between border-b bg-warm/50 px-4 py-3">
              <p className="text-[15px] font-bold text-ink sm:text-[13px]">Notificações</p>
              {unread.length > 0 && (
                <button
                  onClick={markAllRead}
                  className="-my-2 -mr-2 min-h-10 rounded-lg px-2 text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[12px]"
                >
                  Marcar todas como lidas
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto">
              {items.length === 0 ? (
                <p className="px-6 py-8 text-center text-[15px] text-faint sm:text-[12px]">
                  Nenhuma notificação ainda. Pedidos pagos, mensagens e avisos de entrega aparecem aqui.
                </p>
              ) : (
                items.map(n => {
                  const { Icon: NotifIcon, tone } = NOTIF_STYLE[n.type] ?? NOTIF_STYLE_DEFAULT;
                  return (
                    <button
                      key={n.id}
                      onClick={() => handleClick(n)}
                      className={`flex w-full items-start gap-3 border-b border-warm px-4 py-3 text-left transition-colors last:border-0 hover:bg-warm ${!n.read ? 'bg-clay/[0.06]' : ''}`}
                    >
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${tone}`}>
                        <NotifIcon size={13} />
                      </span>
                      <span className="min-w-0 flex-1 pt-0.5">
                        <span
                          className={`block text-sm leading-snug sm:text-[12.5px] ${!n.read ? 'font-semibold text-ink' : 'text-mid'}`}
                        >
                          {n.message}
                        </span>
                        {n.createdAt && (
                          <span className="mt-0.5 block text-sm text-faint sm:text-[12px]">
                            {timeAgo(n.createdAt.toMillis())}
                          </span>
                        )}
                      </span>
                      {!n.read && <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-clay-l" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
