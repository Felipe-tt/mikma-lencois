'use client';
import Image from 'next/image';

import { Avatar, OnlineStack } from '@/components/cart/BuildUi';
import { IconCheck, IconPlus } from '@/components/ui/Icon';
import { lineKey } from '@/lib/cart/sharedCart';
import { formatCurrency } from '@/lib/utils/format';
import type { Cart, CartItem, Product } from '@/types';

// Telas e partes do "montar junto" (page.tsx): cabeçalho, link desligado,
// pedido pago, porta de entrada com o nome e o cartão do produto.

export function BuildHeader({
  live,
  owner,
  online,
}: {
  live: boolean;
  owner: string | undefined;
  online: Array<{ name: string; owner?: boolean }>;
}) {
  return (
    <header className="border-mist bg-paper shrink-0 border-b">
      <div className="flex h-14 items-center gap-3 px-4 md:px-6">
        <Image
          src="/logo-clay.png"
          alt="Mikma Lençóis"
          width={76}
          height={28}
          className="h-7 w-auto shrink-0"
          priority
        />
        {live && (
          <>
            <span className="h-6 w-px shrink-0 bg-mist" aria-hidden="true" />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[12px] font-medium whitespace-nowrap text-faint">Montando junto</p>
              <h1 className="font-display truncate text-[17px] text-ink">
                {owner ? `Carrinho de ${owner}` : 'Carrinho compartilhado'}
              </h1>
            </div>
            <span className="shrink-0">
              <OnlineStack people={online} max={2} />
            </span>
            <span className="hidden shrink-0 items-center gap-1.5 text-[11px] font-semibold text-mid sm:inline-flex">
              {/* Ponto parado: as fotos de quem está junto já mostram a
                  presença; o anel pulsando sem fim só distraía. */}
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
              Ao vivo
            </span>
          </>
        )}
      </div>
    </header>
  );
}

export function LinkOff() {
  return (
    <div className="container-shop py-20 text-center">
      <h1 className="font-display mb-3 text-3xl text-ink">Esse link não está mais ativo</h1>
      <p className="mx-auto max-w-[36ch] text-sm text-mid">
        Quem compartilhou desligou o link ou ele expirou. Peça um novo para continuar montando o pedido.
      </p>
    </div>
  );
}

export function JoinFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="container-shop py-20 text-center">
      <h1 className="font-display mb-3 text-3xl text-ink">Não deu para abrir agora</h1>
      <p className="mx-auto mb-6 max-w-[36ch] text-sm text-mid">
        O link pode continuar valendo. Confira a internet e tente de novo.
      </p>
      <button type="button" onClick={onRetry} className="btn-primary">
        Tentar de novo
      </button>
    </div>
  );
}

export function PaidScreen({ owner, share }: { owner: string | undefined; share: NonNullable<Cart['share']> }) {
  return (
    <div className="container-shop flex min-h-[calc(100dvh-4rem)] items-center justify-center py-12">
      <div className="w-full max-w-sm animate-fade-up text-center">
        <span className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-clay text-paper">
          <IconCheck size={28} strokeWidth={2.2} />
        </span>
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
          {owner ?? 'Quem compartilhou'} finalizou o pedido
        </h1>
        <p className="mt-3 text-[14px] leading-relaxed text-mid">
          {share.paidItems ? `${share.paidItems} ${share.paidItems === 1 ? 'item' : 'itens'} montados juntos. ` : ''}
          Obrigado por ajudar a escolher. Agora é com a gente: o pedido já está sendo preparado.
        </p>
        <ul className="mt-6 flex justify-center -space-x-2" aria-label="Quem montou">
          {[...new Set((share.log ?? []).map(e => e.by))].slice(0, 6).map(n => (
            <li key={n}>
              <Avatar name={n} size={32} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function NameGate({
  owner,
  items,
  count,
  nameDraft,
  setNameDraft,
  onSave,
}: {
  owner: string | undefined;
  items: CartItem[];
  count: number;
  nameDraft: string;
  setNameDraft: (v: string) => void;
  onSave: (v: string) => void;
}) {
  return (
    <div className="container-shop flex min-h-[calc(100dvh-4rem)] items-center justify-center py-12">
      <form
        onSubmit={e => {
          e.preventDefault();
          onSave(nameDraft);
        }}
        className="w-full max-w-sm animate-fade-up text-center"
      >
        {/* Prévia do que já está no carrinho, com quem chamou na frente. */}
        <div className="mb-6 flex items-center justify-center">
          {owner && (
            <span className="relative z-10">
              <Avatar name={owner} size={56} />
            </span>
          )}
          {items
            .filter(i => i.image)
            .slice(0, 3)
            .map((i, n) => (
              <span
                key={lineKey(i)}
                className="relative -ml-3 h-14 w-14 overflow-hidden rounded-2xl bg-warm ring-2 ring-paper"
                style={{ zIndex: 9 - n, transform: `rotate(${(n - 1) * 6}deg)` }}
              >
                <Image src={i.image} alt="" fill sizes="56px" className="object-cover" />
              </span>
            ))}
        </div>
        <h1 className="font-display text-3xl leading-tight text-ink sm:text-4xl">
          {owner ? `${owner} te chamou pra montar o pedido junto` : 'Bora montar o pedido junto'}
        </h1>
        <p className="mt-3 text-[14px] leading-relaxed text-mid">
          {count > 0 ? `Já tem ${count} ${count === 1 ? 'item' : 'itens'} no carrinho. ` : ''}O que você escolher
          aparece na hora para {owner ?? 'quem compartilhou'}.
        </p>
        <label htmlFor="montar-nome" className="sr-only">
          Seu nome
        </label>
        <input
          id="montar-nome"
          value={nameDraft}
          onChange={e => setNameDraft(e.target.value)}
          maxLength={24}
          autoComplete="given-name"
          autoFocus
          placeholder="Seu nome"
          enterKeyHint="go"
          className="border border-mist bg-paper mt-8 h-13 min-h-12 w-full rounded-full px-5 text-center text-[16px] text-ink outline-none focus:border-ink"
        />
        <button
          type="submit"
          disabled={!nameDraft.trim()}
          className="mt-3 h-12 w-full rounded-full bg-ink text-sm font-semibold text-paper transition-colors hover:bg-clay disabled:opacity-40"
        >
          Entrar no carrinho
        </button>
        <p className="mt-4 text-[12px] text-faint">Seu nome aparece para quem está montando junto.</p>
      </form>
    </div>
  );
}

export function CatalogCard({
  p,
  n,
  busy,
  locked,
  justAdded,
  onPick,
  onQuickAdd,
}: {
  p: Product;
  n: number | undefined;
  busy: boolean;
  locked: boolean;
  justAdded: boolean;
  onPick: () => void;
  onQuickAdd: () => Promise<void>;
}) {
  return (
    <li className="relative">
      <button type="button" onClick={onPick} aria-haspopup="dialog" className="group w-full text-left">
        <span className="relative block aspect-square overflow-hidden rounded-xl bg-warm">
          {p.images?.[0] && (
            <Image
              src={p.images[0]}
              alt=""
              fill
              sizes="(min-width: 1536px) 15vw, (min-width: 1024px) 18vw, (min-width: 640px) 30vw, 45vw"
              className="object-cover transition-transform duration-500 group-hover:scale-105"
            />
          )}
          {n && (
            <span className="tabular-nums absolute top-2 left-2 rounded-full bg-ink/90 px-2 py-0.5 text-[10px] font-bold text-paper">
              {n} no carrinho
            </span>
          )}
        </span>
        <span className="block pt-2 pr-1">
          <span className="line-clamp-2 block text-[12.5px] leading-snug font-semibold text-ink">{p.name}</span>
          <span className="tabular-nums mt-0.5 block text-[12px] text-mid">{formatCurrency(p.price)}</span>
        </span>
      </button>
      {/* Uma opção só: o + já coloca no carrinho. Várias: abre a escolha. */}
      <button
        type="button"
        disabled={busy || locked}
        onClick={() => {
          if (p.variants.length !== 1) {
            onPick();
            return;
          }
          void onQuickAdd();
        }}
        aria-label={p.variants.length === 1 ? `Adicionar ${p.name}` : `Escolher opção de ${p.name}`}
        className={`absolute top-1.5 right-1.5 flex h-11 w-11 items-center justify-center rounded-full shadow-sm transition-colors disabled:opacity-50 ${justAdded ? 'bg-clay text-paper' : 'bg-paper/95 text-ink hover:bg-ink hover:text-paper'}`}
      >
        {justAdded ? (
          <IconCheck size={15} strokeWidth={2.6} key="ok" className="animate-badge-bump" />
        ) : (
          <IconPlus size={15} strokeWidth={2.2} strokeLinejoin="miter" />
        )}
      </button>
    </li>
  );
}
