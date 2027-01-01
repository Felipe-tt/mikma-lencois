'use client';
import Image from 'next/image';

import { LikeButton } from '@/components/cart/BuildUi';
import { SwapNote } from '@/components/cart/SwapNote';
import { PillowcaseChooser, pillowcaseOptionsFrom } from '@/components/product/PillowcaseChooser';
import { lineAvailable } from '@/lib/cart/cartLine';
import { lineKey } from '@/lib/cart/sharedCart';
import { getPillowcaseCount, swapPairsPerUnit } from '@/lib/catalog/pillowcaseSwap';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { formatCurrency } from '@/lib/utils/format';
import type { CartItem, Product } from '@/types';

// Linha do carrinho compartilhado e o rodapé com subtotal e frete grátis.

export function CartLine({
  item,
  product,
  catalogLoaded,
  stock,
  pillowcaseStock,
  items,
  pillowcases,
  by,
  likes,
  me,
  busy,
  locked,
  onPick,
  send,
  onRemoved,
}: {
  item: CartItem;
  product: Product | undefined;
  catalogLoaded: boolean;
  stock: Record<string, number>;
  pillowcaseStock: Record<string, number>;
  items: CartItem[];
  pillowcases: Product[];
  by: string | undefined;
  likes: string[];
  me: string;
  busy: boolean;
  locked: boolean;
  onPick: (p: Product) => void;
  send: (key: string, change: object) => Promise<boolean>;
  onRemoved: (item: CartItem) => void;
}) {
  const key = lineKey(item);
  const isBeddingSet = product?.category === 'Jogos de cama';
  // Desconta o que as outras linhas levam do mesmo SKU (o mesmo jogo
  // com e sem fronha trocada): o servidor soma tudo.
  const left = lineAvailable(item, { ...pillowcaseStock, ...stock }, items);
  // Fora do catálogo, variação apagada ou sem estoque.
  const gone =
    (product === undefined && catalogLoaded) ||
    (product !== undefined && !product.variants.some(v => v.id === item.variant.id)) ||
    (stock[item.sku] !== undefined && Math.floor(stock[item.sku]) === 0);
  return (
    <li className="flex animate-fade-up gap-3 px-4 py-3.5 md:px-5">
      <button
        type="button"
        onClick={() => product && onPick(product)}
        disabled={!product}
        tabIndex={-1}
        aria-hidden="true"
        className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-warm"
      >
        {item.image && <Image src={item.image} alt="" fill sizes="64px" className="object-cover" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {product ? (
              <button
                type="button"
                onClick={() => onPick(product)}
                className="line-clamp-2 block max-w-full text-left text-[13px] leading-snug font-semibold text-ink underline-offset-2 hover:underline"
              >
                {item.productName}
              </button>
            ) : (
              <p className="line-clamp-2 text-[13px] leading-snug font-semibold text-ink">{item.productName}</p>
            )}
            <p className="mt-0.5 truncate text-[11px] text-faint">
              {variantLabel(item.variant)}
              {by ? ` · por ${by}` : ''}
            </p>
          </div>
          <span className="tabular-nums shrink-0 text-[13px] font-semibold text-ink">
            {formatCurrency(item.unitPrice * item.quantity)}
          </span>
        </div>
        {item.note && !(isBeddingSet && pillowcases.length > 0) && (
          <SwapNote note={item.note} image={item.swapImage} small />
        )}
        {gone ? (
          <p className="mt-0.5 text-[11px] font-semibold text-red-700">Esgotado: tire ou troque por outro</p>
        ) : left !== undefined && left < 1 ? (
          <p className="mt-0.5 text-[11px] font-semibold text-red-700">Sem estoque nesta combinação: tire ou troque</p>
        ) : (
          left !== undefined &&
          left <= 3 && <p className="mt-0.5 text-[11px] font-semibold text-amber-700">Só restam {Math.floor(left)}</p>
        )}
        <div className="mt-2 flex items-center gap-2">
          <div className="border border-mist bg-paper flex items-center rounded-full">
            <button
              type="button"
              disabled={busy || locked}
              onClick={async () => {
                const ok = await send(key, { op: 'qty', line: key, quantity: item.quantity - 1 });
                if (ok && item.quantity === 1) onRemoved(item);
              }}
              aria-label={item.quantity === 1 ? `Tirar ${item.productName}` : `Diminuir ${item.productName}`}
              className="h-11 w-11 text-mid hover:text-ink disabled:opacity-40"
            >
              {item.quantity === 1 ? '×' : '−'}
            </button>
            <span
              key={item.quantity}
              className="tabular-nums animate-badge-bump w-6 text-center text-[13px]"
              aria-live="polite"
            >
              {item.quantity}
            </span>
            <button
              type="button"
              disabled={busy || locked || (left !== undefined && item.quantity >= left)}
              onClick={() => send(key, { op: 'qty', line: key, quantity: item.quantity + 1 })}
              aria-label={`Aumentar ${item.productName}`}
              className="h-11 w-11 text-mid hover:text-ink disabled:opacity-40"
            >
              +
            </button>
          </div>
          <LikeButton names={likes} me={me} onToggle={() => send(`like:${item.sku}`, { op: 'like', sku: item.sku })} />
        </div>
        {isBeddingSet &&
          pillowcases.length > 0 &&
          product &&
          (() => {
            const size = { fronhaCount: product.fronhaCount, variantSize: product.variants[0]?.size };
            // A fronha precisa cobrir todos os jogos da linha (mesma conta do servidor).
            const perUnit = swapPairsPerUnit(size);
            const options = pillowcaseOptionsFrom(
              pillowcases,
              sku => (pillowcaseStock[sku] ?? 99) - (item.quantity - 1) * perUnit,
              perUnit,
            );
            return (
              <div className="mt-2.5">
                <PillowcaseChooser
                  compact
                  options={options}
                  value={item.swapSku ?? null}
                  fronhaCount={getPillowcaseCount(size)}
                  defaultImage={product.images?.[0]}
                  disabled={busy || locked}
                  onChange={async sku => {
                    await send(key, { op: 'swap', line: key, swapSku: sku });
                  }}
                />
              </div>
            );
          })()}
      </div>
    </li>
  );
}

export function CartFooter({
  count,
  total,
  threshold,
  remaining,
  progress,
  owner,
}: {
  count: number;
  total: number;
  threshold: number;
  remaining: number;
  progress: number;
  owner: string | undefined;
}) {
  return (
    <div className="border-mist bg-paper shrink-0 border-t px-4 py-4 md:px-5">
      <p className="flex items-baseline justify-between">
        <span className="text-[13px] text-mid">
          Subtotal · {count} {count === 1 ? 'item' : 'itens'}
        </span>
        <span className="font-display tabular-nums text-2xl text-ink">{formatCurrency(total)}</span>
      </p>
      {threshold > 0 && (
        <div className="mt-2.5">
          <div className="h-[3px] overflow-hidden rounded-full bg-mist/60">
            <div
              className={`h-full w-[var(--w)] rounded-full transition-[width] duration-700 ${remaining === 0 ? 'bg-clay' : 'bg-ink'}`}
              style={{ '--w': `${progress}%` } as React.CSSProperties}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-mid">
            {remaining === 0 ? (
              'Frete grátis garantido'
            ) : (
              <>
                Faltam <strong className="text-ink">{formatCurrency(remaining)}</strong> para frete grátis
              </>
            )}
          </p>
        </div>
      )}
      <p className="mt-2 text-[11px] text-faint">Frete e pagamento ficam com {owner ?? 'quem compartilhou'}.</p>
    </div>
  );
}
