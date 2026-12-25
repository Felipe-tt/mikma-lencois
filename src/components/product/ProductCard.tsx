'use client';
import Image from 'next/image';
import { useLinkStatus } from 'next/link';
import { useState, ViewTransition } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { NavLink } from '@/components/ui/NavLink';
import { FABRIC_SHORT } from '@/lib/catalog/productOptions';
import { useCardFees } from '@/lib/hooks/useCardFees';
import { useMediaQuery } from '@/lib/hooks/useClientOnly';
import { useWishlist } from '@/lib/hooks/useWishlist';
import { interestFreeHint } from '@/lib/payments/orderPricing';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

import { StaffPriceInsight } from './StaffPriceInsight';

interface Props {
  product: Product;
  priority?: boolean;
  lowStock?: boolean;
}

export function ProductCard({ product, priority = false, lowStock = false }: Props) {
  const img0 = product.images?.[0] ?? null;
  const img1 = product.images?.[1] ?? null;
  const [imgError, setImgError] = useState(false);
  const [hovered, setHovered] = useState(false);
  // Intenção de abrir: no computador, mouse em cima ou foco do teclado; no
  // celular (sem mouse), o cartão aparecer na tela. Carrega a página do
  // produto antes do toque: ela abre na hora e a foto do cartão cresce até a
  // foto grande (sem isso o zoom não acontecia no celular). A página do
  // produto vem do cache (ISR), então carregar antes custa pouco.
  const [pointerIntent, setIntent] = useState(false);
  const touchOnly = useMediaQuery('(hover: none)');
  // A segunda foto só aparece com o mouse em cima: no celular (sem mouse)
  // ela nunca era vista, mas cada cartão baixava as duas.
  const canHover = useMediaQuery('(hover: hover)');
  const intent = pointerIntent || touchOnly;
  const { isFavorite, toggle } = useWishlist();
  const { requireAuth } = useAuthModal();
  const favorite = isFavorite(product.id);
  // Preço cheio é o do cartão (com a taxa da operadora, parcela igual à do
  // checkout); o PIX vem embaixo como o preço com desconto. Até a taxa do
  // painel chegar, usa a taxa padrão: só muda se o painel tiver outra.
  const cardFees = useCardFees();
  const hint = interestFreeHint(product.price, cardFees ?? undefined);
  // Só anima o coração quando a pessoa toca: sem isso, todos os favoritos
  // "pulavam" juntos quando a lista carregava.
  const [pops, setPops] = useState(0);
  // Foto que ainda está baixando quando o cartão aparece entra com fade
  // (a transição de opacidade que já existe), em vez de surgir seca por
  // cima do fundo. Só depois de o JS rodar e só se ela não estiver pronta:
  // sem JS, ou com a foto em cache, aparece direto. A primeira da lista
  // (priority, o LCP) fica de fora.
  const [waiting, setWaiting] = useState(false);

  const isNew = product.tags?.includes('novo') || product.tags?.includes('new');
  const isBestSeller = product.tags?.includes('bestseller') || product.tags?.includes('mais vendido');
  const badge = isNew ? 'Novo' : isBestSeller ? 'Destaque' : null;

  function handleFavoriteClick() {
    requireAuth(() => {
      setPops(n => n + 1);
      void toggle(product.id);
    }, 'Entre para salvar nos favoritos.');
  }

  // O botão de favoritar fica como irmão do link (não dentro dele): botão
  // dentro de <a> é interativo aninhado, e leitor de tela/teclado se perdiam.
  // Meta e cores pra dar hierarquia ao card (antes era só nome + preço em
  // 12px, todos iguais): categoria · tecido em cima, bolinhas das cores.
  // Todo produto é malha 100% algodão: o tecido salvo na variação (produtos
  // antigos podem ter outro) não aparece.
  const meta = [product.category, FABRIC_SHORT].filter(Boolean).join(' · ');

  return (
    <div
      className="group relative"
      // Zoom e segunda foto só com mouse: no celular o toque também dispara
      // "mouseenter", e a foto ficava ampliada até tocar em outro lugar.
      onPointerEnter={e => {
        setIntent(true);
        if (e.pointerType === 'mouse') setHovered(true);
      }}
      onFocus={() => setIntent(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <NavLink
        href={`/produtos/${product.id}`}
        prefetch={intent ? true : null}
        className="relative block focus-visible:outline-offset-4"
      >
        {/* Imagem. Mesmo nome da foto grande da página do produto: ao abrir,
            a foto do cartão cresce até virar a foto da página (e volta ao
            retornar), em vez de uma sumir e a outra aparecer. */}
        <ViewTransition name={`produto-${product.id}`} share="morph" default="none">
          <div className="relative aspect-[4/5] [transform:translateZ(0)] overflow-hidden rounded-2xl bg-warm">
            {img0 && !imgError ? (
              <>
                <Image
                  src={img0}
                  alt={product.name}
                  fill
                  priority={priority}
                  // priority só pré-carrega: sem fetchPriority a primeira foto da
                  // lista (o LCP do Lighthouse) baixava junto com as outras.
                  fetchPriority={priority ? 'high' : undefined}
                  sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                  ref={el => {
                    if (el && !priority && !el.complete) setWaiting(true);
                  }}
                  onLoad={() => setWaiting(false)}
                  className={`object-cover [transition:opacity_350ms_ease-out,transform_600ms_cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:scale-100 ${
                    img1 && hovered ? 'scale-[1.03] opacity-0' : hovered ? 'scale-[1.04]' : 'scale-100'
                  } ${waiting ? 'opacity-0' : ''}`}
                  onError={() => {
                    setWaiting(false);
                    setImgError(true);
                  }}
                />
                {img1 && canHover && (
                  <Image
                    src={img1}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                    className={`object-cover [transition:opacity_350ms_ease-out,transform_600ms_cubic-bezier(0.2,0.7,0.2,1)] motion-reduce:scale-100 ${
                      hovered ? 'scale-100 opacity-100' : 'scale-[1.03] opacity-0'
                    }`}
                  />
                )}
              </>
            ) : (
              <div className="flex h-full items-center justify-center bg-warm">
                <BrandLogo alt="" className="h-auto w-28 opacity-[0.12]" />
              </div>
            )}

            {/* Selos: theme-locked porque ficam sobre a foto (no escuro o "Destaque" virava creme e sumia) */}
            {(badge || lowStock) && (
              <div className="theme-locked absolute top-3 left-3 z-10 flex flex-col items-start gap-1.5">
                {badge && (
                  <span
                    className={`rounded-full px-2.5 py-[5px] text-[10px] leading-none font-semibold tracking-[0.14em] uppercase ${
                      isNew ? 'bg-paper/95 text-ink' : 'bg-ink text-paper'
                    }`}
                  >
                    {badge}
                  </span>
                )}
                {lowStock && (
                  <span className="rounded-full bg-paper/95 px-2.5 py-[5px] text-[10px] leading-none font-semibold tracking-[0.14em] text-clay uppercase">
                    Últimas peças
                  </span>
                )}
              </div>
            )}

            {/* "Ver produto" que sobe no hover (só em quem tem mouse) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 bottom-3 hidden translate-y-2 items-center justify-between rounded-full bg-paper/90 px-4 py-2.5 text-[10px] font-semibold tracking-[0.16em] text-ink uppercase opacity-0 backdrop-blur-sm transition-[opacity,transform] duration-200 ease-out group-hover:translate-y-0 group-hover:opacity-100 motion-reduce:translate-y-0 [@media(hover:hover)]:flex"
            >
              Ver produto
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </div>
          </div>
        </ViewTransition>
        {/* Fora da ViewTransition: não entra no "zoom" da foto. */}
        <TapPending />

        {/* Info */}
        <div className="pt-3.5 pb-1">
          {meta && (
            <p className="mb-1.5 truncate text-[10px] font-medium tracking-[0.14em] text-faint uppercase">{meta}</p>
          )}
          <p className="line-clamp-2 min-h-[2lh] text-[13.5px] leading-snug text-ink decoration-mist-d decoration-1 underline-offset-[5px] group-hover:underline sm:text-[14px]">
            {product.name}
          </p>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <p className="font-display tabular-nums text-[1.15rem] leading-none font-normal tracking-[-0.01em] text-ink">
              <StaffPriceInsight productId={product.id}>{formatCurrency(hint.totalCents)}</StaffPriceInsight>
            </p>
          </div>
          <p className="mt-1.5 min-h-[3lh] text-[11.5px] leading-snug text-mid">
            {hint.n > 1 && (
              <span className="tabular-nums block">
                {hint.n}x de {formatCurrency(hint.perCents)} sem juros
              </span>
            )}
            <span className="tabular-nums font-semibold text-emerald-800">{formatCurrency(product.price)} no PIX</span>
          </p>
        </div>
      </NavLink>

      {/* Favoritar */}
      <button
        type="button"
        onClick={handleFavoriteClick}
        aria-label={favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
        aria-pressed={favorite}
        className={`theme-locked absolute top-2 right-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-paper/85 backdrop-blur-sm transition-[opacity,transform] duration-200 hover:scale-110 focus-visible:opacity-100 active:scale-90 ${
          favorite ? '' : 'group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0'
        }`}
      >
        {/* O coração enche de dentro para fora ao favoritar (o recheio cresce
            do centro), em vez de trocar de vazio para cheio num quadro. */}
        <svg
          aria-hidden="true"
          key={pops}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke={favorite ? '#b45744' : 'currentColor'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={favorite ? (pops > 0 ? 'animate-heart-pop' : '') : 'text-ink/70'}
        >
          <path
            fill="#b45744"
            stroke="none"
            className={`origin-center transition-[scale] duration-300 ease-(--ease-enter) [transform-box:fill-box] ${favorite ? `scale-100 ${pops > 0 ? 'motion-safe:starting:scale-0' : ''}` : 'scale-0'}`}
            d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z"
          />
          <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z" />
        </svg>
      </button>
    </div>
  );
}

/** Toque no celular: a página do produto ainda não carregou (sem mouse não
 *  há "passar por cima" para carregar antes). Mostra que o toque pegou; a
 *  foto cresce até a página quando ela chega. */
function TapPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      aria-hidden="true"
      className="theme-locked pointer-events-none absolute inset-x-0 top-0 flex aspect-[4/5] animate-fade-in items-center justify-center rounded-2xl bg-ink/10"
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-paper/90 shadow-sm">
        <span className="spinner-dark" />
      </span>
    </span>
  );
}
