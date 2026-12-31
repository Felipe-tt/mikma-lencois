import Image from 'next/image';
import Link from 'next/link';

import { LikeButton } from '@/components/cart/BuildUi';
import { SwapNote } from '@/components/cart/SwapNote';
import { PillowcaseChooser, pillowcaseOptionsFrom } from '@/components/product/PillowcaseChooser';
import { IconClose } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { lineAvailable } from '@/lib/cart/cartLine';
import { getPillowcaseCount, swapPairsPerUnit } from '@/lib/catalog/pillowcaseSwap';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { getStockUrgency } from '@/lib/inventory/stockUrgency';
import { formatCurrency } from '@/lib/utils/format';

import type { CartModel } from './cartModel';

// Avisos e a lista de itens: foto, quantidade, fronha e preço.
export function CartItemList({ f }: { f: CartModel }) {
  const {
    cart,
    stockMap,
    activeMap,
    productMap,
    fronhas,
    fronhaStock,
    swapping,
    priceChanges,
    removing,
    itemError,
    items,
    removeItem,
    stepQty,
    swapFronha,
  } = f;
  return (
    <>
      {itemError && (
        <p role="alert" className="border mb-2 rounded-2xl border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {itemError}
        </p>
      )}
      {priceChanges.length > 0 && (
        <p
          role="status"
          className="border mb-2 rounded-2xl border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {priceChanges.length === 1 ? (
            <>
              O preço de <strong>{priceChanges[0].productName}</strong> mudou de {formatCurrency(priceChanges[0].from)}{' '}
              para {formatCurrency(priceChanges[0].to)}.
            </>
          ) : (
            <>
              Alguns preços mudaram desde que você adicionou:{' '}
              {priceChanges.map(c => `${c.productName} (agora ${formatCurrency(c.to)})`).join(', ')}.
            </>
          )}
        </p>
      )}
      <div className="divide-y divide-mist/70">
        {items.map((item, index) => {
          const lineKey = item.note ? `${item.sku}::${item.note}` : item.sku;
          // Com 1 peça o − tira o item: mostra a lixeira, para o toque
          // não pegar ninguém de surpresa (e o leitor diz "Remover").
          const last = item.quantity <= 1;
          const stepper = (
            <div className="border border-mist flex items-center overflow-hidden rounded-full">
              <button
                type="button"
                onClick={() => stepQty(item, -1)}
                className={`flex h-11 w-11 items-center justify-center text-mid transition-colors hover:bg-warm active:bg-warm-d active:duration-press ${last ? 'hover:text-red-600' : 'hover:text-ink'}`}
                aria-label={last ? `Remover ${item.productName}` : `Diminuir quantidade de ${item.productName}`}
              >
                {last ? (
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
                  </svg>
                ) : (
                  <svg aria-hidden="true" width="12" height="2" viewBox="0 0 12 2" fill="currentColor">
                    <rect width="12" height="2" rx="1" />
                  </svg>
                )}
              </button>
              <span aria-live="polite" className="tabular-nums w-9 text-center text-sm font-semibold text-ink">
                <Rolling value={item.quantity} />
              </span>
              <button
                type="button"
                onClick={() => stepQty(item, 1)}
                disabled={(lineAvailable(item, stockMap, items) ?? 99) <= item.quantity}
                className="flex h-11 w-11 items-center justify-center text-mid transition-colors hover:bg-warm hover:text-ink active:bg-warm-d active:duration-press disabled:cursor-not-allowed disabled:opacity-30"
                aria-label={`Aumentar quantidade de ${item.productName}`}
              >
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M6 0a1 1 0 011 1v4h4a1 1 0 110 2H7v4a1 1 0 11-2 0V7H1a1 1 0 010-2h4V1a1 1 0 011-1z" />
                </svg>
              </button>
            </div>
          );
          return (
            <div
              key={lineKey}
              className={`relative flex gap-4 py-6 transition-opacity sm:gap-5 ${removing === lineKey ? 'pointer-events-none opacity-40' : ''}`}
            >
              {/* Imagem. Mesmo destino do nome ao lado: fora do Tab e do
                      leitor de tela, senão cada item era anunciado duas vezes. */}
              <Link
                href={`/produtos/${item.productId}`}
                tabIndex={-1}
                aria-hidden="true"
                className="border relative block h-24 w-20 shrink-0 overflow-hidden rounded-xl border-mist/60 bg-warm sm:h-28 sm:w-24"
              >
                {item.image ? (
                  <Image
                    src={item.image}
                    alt=""
                    fill
                    sizes="96px"
                    // As primeiras aparecem sem rolar: sem esperar o lazy.
                    // Mesmas props do preloadCartImage (cartPrefetch).
                    loading={index < 2 ? 'eager' : undefined}
                    fetchPriority={index === 0 ? 'high' : undefined}
                    className="object-cover transition-transform duration-300 hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <span className="font-display text-2xl text-faint/30">M</span>
                  </div>
                )}
              </Link>

              {/* Info */}
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Link
                  href={`/produtos/${item.productId}`}
                  className="line-clamp-2 pr-10 text-sm leading-snug font-semibold text-ink transition-colors hover:text-clay sm:pr-0 md:pr-10 lg:pr-0"
                >
                  {item.productName}
                </Link>
                {(item.variant?.size || item.variant?.colorName || item.variant?.color) && (
                  <p className="text-xs text-faint">
                    {variantLabel({
                      size: item.variant.size,
                      color: item.variant.color,
                      colorName: item.variant.colorName,
                    })}
                  </p>
                )}
                {(() => {
                  const product = productMap[item.productId];
                  if (product?.category !== 'Jogos de cama' || fronhas.length === 0) {
                    return <SwapNote note={item.note} image={item.swapImage} />;
                  }
                  const size = { fronhaCount: product.fronhaCount, variantSize: product.variants?.[0]?.size };
                  // A fronha precisa cobrir todos os jogos da linha (mesma conta do servidor).
                  const perUnit = swapPairsPerUnit(size);
                  const options = pillowcaseOptionsFrom(
                    fronhas,
                    sku => (fronhaStock[sku] ?? 99) - (item.quantity - 1) * perUnit,
                    perUnit,
                  );
                  return (
                    <div className="mt-1 max-w-sm">
                      <PillowcaseChooser
                        compact
                        options={options}
                        value={item.swapSku ?? null}
                        fronhaCount={getPillowcaseCount(size)}
                        defaultImage={product.images?.[0]}
                        disabled={swapping === lineKey}
                        onChange={sku => swapFronha(item, sku)}
                      />
                    </div>
                  );
                })()}
                {cart?.share && !cart.share.paidAt && cart.share.addedBy?.[item.sku] && (
                  <p className="text-xs text-mid">Colocado por {cart.share.addedBy[item.sku]}</p>
                )}
                {cart?.share && !cart.share.paidAt && <LikeButton names={cart.share.likes?.[item.sku] ?? []} me="" />}
                {(() => {
                  if (activeMap[item.productId] === false) {
                    return (
                      <p className="text-xs font-semibold text-red-600">
                        Produto não está mais disponível, remova do carrinho
                      </p>
                    );
                  }
                  // Com fronha trocada, conta também o estoque dela: sem isso o
                  // checkout travava sem dizer qual linha estava em falta.
                  const avail = lineAvailable(item, stockMap, items);
                  if (avail === 0) {
                    return <p className="text-xs font-semibold text-red-600">Fora de estoque, remova do carrinho</p>;
                  }
                  if (avail !== undefined && avail < item.quantity) {
                    return (
                      <p className="text-xs font-semibold text-red-600">
                        Só {avail} disponíve{avail === 1 ? 'l' : 'is'}, diminua a quantidade
                      </p>
                    );
                  }
                  const urgency = avail !== undefined ? getStockUrgency(avail) : null;
                  if (urgency) {
                    return (
                      <p
                        className={`flex items-center gap-1.5 text-[12px] font-medium ${urgency.level === 'critical' ? 'text-clay' : 'text-mid'}`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${urgency.level === 'critical' ? 'bg-clay' : 'bg-amber-400'}`}
                        />
                        {urgency.text}
                      </p>
                    );
                  }
                  return null;
                })()}
                {/* Total da linha em destaque; preço unitário embaixo quando
                        há mais de uma peça (antes só o unitário, e com 2 peças
                        a conta não fechava com o subtotal). */}
                <div className="mt-auto flex items-end justify-between gap-3 pt-1">
                  <div>
                    <p className="font-display tabular-nums text-[1.15rem] leading-none text-ink">
                      <Rolling value={item.unitPrice * item.quantity}>
                        {formatCurrency(item.unitPrice * item.quantity)}
                      </Rolling>
                    </p>
                    {item.quantity > 1 && (
                      <p className="tabular-nums mt-1 text-[11px] text-faint">
                        {item.quantity} × {formatCurrency(item.unitPrice)}
                      </p>
                    )}
                  </div>
                  {/* Celular: quantidade ao lado do preço, liberando a largura do nome.
                      No tablet em pé (md) também: com o resumo ao lado, a
                      coluna dela deixava o nome da fronha sem largura. */}
                  <div className="sm:hidden md:block lg:hidden">{stepper}</div>
                </div>
              </div>

              {/* Qtd + remove */}
              <button
                onClick={() => removeItem(item.sku, item.note)}
                aria-label={`Remover ${item.productName}`}
                data-remove-index={index}
                className="absolute top-3.5 -right-2 flex h-11 w-11 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-red-600 sm:hidden md:flex lg:hidden"
              >
                <IconClose size={13} strokeWidth={2} strokeLinejoin="miter" />
              </button>
              <div className="hidden shrink-0 flex-col items-end justify-between sm:flex md:hidden lg:flex">
                <button
                  onClick={() => removeItem(item.sku, item.note)}
                  aria-label={`Remover ${item.productName}`}
                  data-remove-index={index}
                  className="-mx-3 -my-3 rounded-full px-3 py-3 text-xs font-medium text-faint transition-colors hover:bg-warm hover:text-red-600"
                >
                  Remover
                </button>
                {stepper}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
