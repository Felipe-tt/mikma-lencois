'use client';
import { collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { Thumb } from '@/components/ui/Thumb';
import { setReturnTo } from '@/lib/auth/returnTo';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useWishlist } from '@/lib/hooks/useWishlist';
import { callApi } from '@/lib/platform/callApi';
import { toAddress, streetLine, cityLine } from '@/lib/shipping/address';
import { formatCurrency, formatTsDateTime, TIME_ZONE } from '@/lib/utils/format';
import type { Address, Order, OrderStatus } from '@/types';

import { ContaSkeleton } from './ContaSkeleton';

const ICON = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const LINKS = [
  {
    href: '/conta/pedidos',
    label: 'Meus pedidos',
    desc: 'Status, rastreio e histórico das suas compras',
    icon: (
      <svg {...ICON}>
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="16" y1="13" x2="8" y2="13" />
        <line x1="16" y1="17" x2="8" y2="17" />
      </svg>
    ),
  },
  {
    href: '/favoritos',
    label: 'Favoritos',
    desc: 'Os produtos que você salvou pra ver depois',
    icon: (
      <svg {...ICON}>
        <path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z" />
      </svg>
    ),
  },
  {
    href: '/conta/cartoes',
    label: 'Cartões salvos',
    desc: 'Pague com um toque nas próximas compras',
    icon: (
      <svg {...ICON}>
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <line x1="2" y1="10" x2="22" y2="10" />
        <line x1="6" y1="15" x2="10" y2="15" />
      </svg>
    ),
  },
  {
    href: '/perfil',
    label: 'Meus dados',
    desc: 'Nome, endereço salvo e privacidade',
    icon: (
      <svg {...ICON}>
        <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    ),
  },
  {
    href: '/trocas-e-devolucoes',
    label: 'Trocas e devoluções',
    desc: 'Como trocar ou devolver em até 7 dias',
    icon: (
      <svg {...ICON}>
        <polyline points="17 1 21 5 17 9" />
        <path d="M3 11V9a4 4 0 014-4h14" />
        <polyline points="7 23 3 19 7 15" />
        <path d="M21 13v2a4 4 0 01-4 4H3" />
      </svg>
    ),
  },
];

// Etapas mostradas no cartão do pedido em andamento.
const STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'paid', label: 'Pago' },
  { key: 'preparing', label: 'Em preparo' },
  { key: 'shipped', label: 'A caminho' },
  { key: 'delivered', label: 'Entregue' },
];
const STEP_INDEX: Partial<Record<OrderStatus, number>> = {
  pending_payment: -1,
  paid: 0,
  preparing: 1,
  shipped: 2,
  delivered: 3,
};
const ACTIVE: OrderStatus[] = ['pending_payment', 'paid', 'preparing', 'shipped'];
// Pedido feito de verdade: tudo menos cancelado e PIX vencido.
const PLACED: OrderStatus[] = ['pending_payment', 'paid', 'preparing', 'shipped', 'delivered'];

function memberSince(creationTime?: string) {
  if (!creationTime) return null;
  const d = new Date(creationTime);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: TIME_ZONE });
}

/** Invalida o login em todos os aparelhos (celular perdido, computador emprestado). */
async function signOutEverywhere(logout: () => Promise<void>) {
  const { confirmed } = await confirmDialog({
    message: 'Sair de todos os aparelhos?',
    detail:
      'Sua conta será desconectada em todos os celulares e computadores, inclusive neste. Depois é só entrar de novo.',
    confirmLabel: 'Sair de todos',
  });
  if (!confirmed) return;
  try {
    const { res } = await callApi('/api/auth/revoke-sessions', { method: 'POST' });
    if (!res.ok) throw new Error();
    await logout();
  } catch {
    await confirmDialog({ message: 'Não foi possível sair dos outros aparelhos. Tente de novo.', alertOnly: true });
  }
}

export default function ContaPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const { productIds, loading: wishLoading } = useWishlist();
  const [orders, setOrders] = useState<Order[] | null>(null);
  // Pedidos feitos (sem cancelados e PIX vencidos), contados no servidor:
  // antes a conta saía dos 20 últimos e travava em 20.
  const [placed, setPlaced] = useState<number | null | undefined>(undefined);
  const [address, setAddress] = useState<Address | null | undefined>(undefined);

  useEffect(() => {
    if (!loading && !user) {
      setReturnTo('/conta');
      router.replace('/entrar');
    }
  }, [user, loading, router]);

  // Últimos pedidos (pro cartão do pedido em andamento e a contagem) e o
  // endereço salvo. Falha silenciosa: a página continua útil sem eles.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getDocs(query(collection(db, 'orders'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'), limit(20)))
      .then(snap => {
        if (!cancelled) setOrders(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Order));
      })
      .catch(() => {
        if (!cancelled) setOrders([]);
      });
    getCountFromServer(query(collection(db, 'orders'), where('userId', '==', user.uid), where('status', 'in', PLACED)))
      .then(snap => {
        if (!cancelled) setPlaced(snap.data().count);
      })
      .catch(() => {
        if (!cancelled) setPlaced(null);
      });
    getDoc(doc(db, 'users', user.uid))
      .then(snap => {
        if (!cancelled) setAddress(toAddress(snap.data()?.address));
      })
      .catch(() => {
        if (!cancelled) setAddress(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (loading || !user) return <ContaSkeleton />;

  const firstName = user.displayName?.split(' ')[0] || 'cliente';
  const initial = (user.displayName || user.email || '?').trim().charAt(0).toUpperCase();
  const since = memberSince(auth.currentUser?.metadata.creationTime);
  const current = orders?.find(o => ACTIVE.includes(o.status));
  const hasPlaced = !!placed || !!orders?.some(o => PLACED.includes(o.status));

  return (
    <div>
      {/* ── Cabeçalho com avatar ── */}
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop flex animate-fade-up items-center gap-4 py-6 sm:gap-8 sm:py-9">
          <span
            aria-hidden="true"
            className="font-display flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-clay text-[1.6rem] text-paper shadow-[0_12px_28px_-14px_rgba(180,87,68,0.7)] ring-4 ring-paper sm:h-20 sm:w-20 sm:text-[2.3rem]"
          >
            {initial}
          </span>
          <div className="min-w-0">
            <p className="mb-1 text-[11px] font-medium tracking-[0.08em] text-faint sm:mb-2">Área do cliente</p>
            <h1 className="font-display text-[1.75rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-[2.6rem]">
              Olá, {firstName}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-mid sm:mt-2 sm:text-[13px]">
              <span className="truncate">{user.email}</span>
              {/* No celular a data vai para a linha de baixo: o "·" ficava sozinho no fim da linha. */}
              {since && (
                <>
                  <span className="hidden text-mist-d sm:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="basis-full sm:basis-auto">Cliente desde {since}</span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>

      <div className="container-shop flex flex-col gap-8 py-6 pb-20 sm:gap-10 sm:py-8">
        {/* ── Pedido em andamento ── */}
        <section aria-labelledby="pedido-atual" className="animate-fade-up [animation-delay:60ms]">
          <h2 id="pedido-atual" className="mb-3 font-sans text-[10px] font-bold tracking-[0.18em] text-faint uppercase">
            Pedido em andamento
          </h2>
          {orders === null ? (
            <div className="skeleton h-[148px] !rounded-3xl" />
          ) : current ? (
            <CurrentOrderCard order={current} />
          ) : (
            <div className="border flex flex-col justify-between gap-5 rounded-3xl border-dashed border-mist-d px-6 py-8 sm:flex-row sm:items-center sm:px-8">
              <div>
                <p className="font-display text-[1.35rem] leading-tight text-ink">Nenhum pedido em andamento</p>
                <p className="mt-1.5 text-[13px] text-mid">
                  {hasPlaced
                    ? 'Seus pedidos anteriores ficam em Meus pedidos.'
                    : 'Quando você comprar, acompanha tudo por aqui.'}
                </p>
              </div>
              <Link href="/produtos" className="btn-primary shrink-0 self-start sm:self-auto">
                Ver produtos
              </Link>
            </div>
          )}
        </section>

        {/* ── Atalhos ── */}
        <section
          aria-label="Atalhos"
          className="grid animate-fade-up grid-cols-1 gap-3 [animation-delay:180ms] sm:grid-cols-2 sm:gap-4"
        >
          {/* As contagens e o endereço vão na própria linha do atalho (antes
              eram cartões à parte que repetiam os mesmos links). */}
          {LINKS.map(({ href, label, desc: baseDesc, icon }) => {
            // Sem a contagem (falhou), fica o texto padrão, sem número errado.
            // Enquanto a contagem ou o endereço vêm, uma linha de espera no
            // lugar: antes aparecia o texto padrão e ele trocava pelo número
            // na frente da pessoa, meio segundo depois.
            const waiting =
              (href === '/conta/pedidos' && placed === undefined) ||
              (href === '/favoritos' && wishLoading) ||
              (href === '/perfil' && address === undefined);
            const desc =
              href === '/conta/pedidos' && typeof placed === 'number'
                ? `${placed} ${placed === 1 ? 'pedido' : 'pedidos'} · status e rastreio`
                : href === '/favoritos'
                  ? `${productIds.length} ${productIds.length === 1 ? 'produto salvo' : 'produtos salvos'}`
                  : href === '/perfil' && address !== undefined
                    ? address
                      ? [streetLine(address), cityLine(address)].filter(Boolean).join(' · ')
                      : 'Nenhum endereço salvo'
                    : baseDesc;
            return (
              <Link
                key={href}
                href={href}
                className="border border-mist bg-paper group flex items-center gap-4 rounded-2xl px-4 py-3.5 transition-[background-color,border-color,box-shadow] duration-200 hover:border-mist-d hover:bg-warm/50 hover:shadow-[0_14px_30px_-22px_rgba(30,18,8,0.35)] sm:gap-5 sm:px-6 sm:py-5"
              >
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-clay/10 text-clay transition-colors duration-200 group-hover:bg-clay group-hover:text-paper"
                >
                  {icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-ink">{label}</span>
                  {waiting ? (
                    <span aria-hidden="true" className="mt-0.5 flex h-[18px] items-center">
                      <span className="skeleton block h-3 w-40 max-w-full !rounded-full" />
                    </span>
                  ) : (
                    <span
                      className={`mt-0.5 block animate-fade-in text-[13px] leading-snug text-mid ${href === '/perfil' ? 'truncate' : ''}`}
                    >
                      {desc}
                    </span>
                  )}
                </span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="shrink-0 text-faint transition-[transform,color] duration-200 group-hover:translate-x-0.5 group-hover:text-ink"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
            );
          })}
        </section>

        <div className="-ml-4 flex flex-wrap items-center gap-x-2">
          <button
            onClick={logout}
            className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-[13px] text-mid transition-colors hover:bg-warm hover:text-ink"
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
            >
              <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            Sair da conta
          </button>
          <button
            onClick={() => signOutEverywhere(logout)}
            className="inline-flex h-11 items-center rounded-full px-4 text-[13px] text-faint transition-colors hover:bg-warm hover:text-ink"
          >
            Sair de todos os aparelhos
          </button>
        </div>
      </div>
    </div>
  );
}

function CurrentOrderCard({ order }: { order: Order }) {
  const step = STEP_INDEX[order.status] ?? -1;
  const pending = order.status === 'pending_payment';
  const first = order.items[0];
  return (
    <Link
      href={`/pedidos/${order.id}`}
      className="border border-mist bg-paper group block rounded-3xl p-5 transition-[border-color,box-shadow] duration-200 hover:border-mist-d hover:shadow-[0_18px_40px_-26px_rgba(30,18,8,0.4)] sm:p-7"
    >
      <div className="flex items-start gap-4 sm:gap-5">
        {first?.image && (
          <span className="relative h-[70px] w-14 shrink-0 overflow-hidden rounded-xl bg-warm sm:h-20 sm:w-16">
            <Thumb src={first.image} />
            {order.items.length > 1 && (
              <span className="absolute right-1 bottom-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-ink/85 px-1 text-[10px] font-bold text-paper">
                +{order.items.length - 1}
              </span>
            )}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex flex-wrap gap-x-2 text-[11px] text-faint">
                <span className="font-mono">#{order.id.slice(-8).toUpperCase()}</span>
                {order.createdAt && <span className="whitespace-nowrap">{formatTsDateTime(order.createdAt)}</span>}
              </p>
              <p className="mt-1 line-clamp-2 text-[14px] leading-snug font-semibold text-ink sm:text-[15px]">
                {first?.productName}
                {order.items.length > 1 ? ` e mais ${order.items.length - 1}` : ''}
              </p>
            </div>
            <p className="font-display tabular-nums shrink-0 text-[1.3rem] leading-none text-ink">
              {formatCurrency(order.totalCents)}
            </p>
          </div>

          {pending ? (
            <p className="border mt-4 inline-flex items-center gap-2 rounded-full border-amber-200/80 bg-amber-50 px-3 py-1.5 text-[12px] font-medium text-amber-800">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" aria-hidden="true" />
              Aguardando pagamento
            </p>
          ) : (
            <ol className="mt-5 grid grid-cols-4 gap-1.5" aria-label="Andamento do pedido">
              {STEPS.map((s, i) => (
                <li key={s.key} aria-current={i === step ? 'step' : undefined} className="min-w-0">
                  <span
                    aria-hidden="true"
                    className={`block h-1.5 rounded-full transition-colors ${i <= step ? 'bg-clay' : 'bg-mist'}`}
                  />
                  <span
                    className={`mt-2 block truncate text-[11px] ${i === step ? 'font-semibold text-ink' : i < step ? 'text-mid' : 'text-faint'}`}
                  >
                    {s.label}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <p className="border-mist mt-5 flex items-center justify-between border-t pt-4 text-[13px] font-medium text-ink">
        {pending ? 'Pagar ou ver detalhes' : 'Acompanhar pedido'}
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="transition-transform duration-200 group-hover:translate-x-0.5"
        >
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </p>
    </Link>
  );
}
