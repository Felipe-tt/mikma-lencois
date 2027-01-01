'use client';
import Image from 'next/image';
import { useEffect, useState } from 'react';

import { PillowcaseChooser, pillowcaseOptionsFrom } from '@/components/product/PillowcaseChooser';
import { SizeMeasures, lineForSize } from '@/components/product/SizeMeasures';
import { IconX } from '@/components/ui/Icon';
import { Overlay } from '@/components/ui/Overlay';
import { MAX_SHARED_QTY } from '@/lib/cart/constants';
import { getPillowcaseCount, swapPairsPerUnit } from '@/lib/catalog/pillowcaseSwap';
import { FABRIC_LABEL, SIZE_LABEL } from '@/lib/catalog/productOptions';
import { variantLabel } from '@/lib/catalog/variantLabel';
import type { PackageLine } from '@/lib/shipping/packageContents';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

interface SheetAddOptions {
  swapSku: string | null;
  quantity: number;
}

/**
 * Detalhes do produto sem sair do "Montar junto", com o mesmo que a página
 * do produto oferece: fotos, a opção com a cor, o estoque ("só restam 2"),
 * as medidas do que vem no pacote, a troca da fronha (jogo de cama) e a
 * quantidade. Em celular abre como folha de baixo, no computador como janela.
 */
export function ProductSheet({
  product,
  fronhas = [],
  packageLines = [],
  packageNote,
  onAdd,
  onClose,
}: {
  product: Product;
  /** Fronhas avulsas do catálogo, para trocar a do jogo. */
  fronhas?: Product[];
  /** O que vem no pacote de cada tamanho (tabela das Configurações). */
  packageLines?: PackageLine[];
  packageNote?: string;
  /** true quando entrou no carrinho (aí a folha fecha), ou a mensagem de erro. */
  onAdd: (variantId: string, opts: SheetAddOptions) => Promise<true | string>;
  onClose: () => void;
}) {
  const isBeddingSet = product.category === 'Jogos de cama';
  const [stock, setStock] = useState<Record<string, number> | null>(null);
  const [chosen, setChosen] = useState(product.variants.length === 1 ? product.variants[0].id : '');
  const [swapSku, setSwapSku] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [photo, setPhoto] = useState(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const images = product.images?.length ? product.images : [];
  const titleId = `sheet-${product.id}`;

  useEffect(() => {
    const skus = [
      ...product.variants.map(v => `${product.id}_${v.id}`),
      ...(isBeddingSet ? fronhas.flatMap(f => f.variants.slice(0, 1).map(v => `${f.id}_${v.id}`)) : []),
    ]
      .slice(0, 30)
      .join(',');
    fetch(`/api/stock?skus=${encodeURIComponent(skus)}`)
      .then(r => (r.ok ? r.json() : {}))
      .then(setStock)
      .catch(() => setStock({}));
  }, [product, fronhas, isBeddingSet]);

  const free = (sku: string) => {
    const n = stock?.[sku];
    return n === undefined ? undefined : Math.floor(n);
  };
  const left = (id: string) => free(`${product.id}_${id}`);
  const variant = product.variants.find(v => v.id === chosen);
  const size = { fronhaCount: product.fronhaCount, variantSize: product.variants[0]?.size };
  const pairsPerUnit = swapPairsPerUnit(size);
  const pillowcaseOptions = isBeddingSet ? pillowcaseOptionsFrom(fronhas, sku => stock?.[sku] ?? 99, pairsPerUnit) : [];
  // Quantos dá para levar: estoque da opção e, com a fronha trocada, quantos jogos ela cobre.
  const maxQty = Math.max(
    1,
    Math.min(
      MAX_SHARED_QTY,
      variant ? (left(variant.id) ?? MAX_SHARED_QTY) : MAX_SHARED_QTY,
      swapSku ? Math.floor((stock?.[swapSku] ?? 99) / pairsPerUnit) : MAX_SHARED_QTY,
    ),
  );
  const shownQty = Math.min(qty, maxQty);
  const chosenLeft = variant ? left(variant.id) : undefined;
  const soldOut = chosenLeft !== undefined && chosenLeft <= 0;
  const measures = lineForSize(packageLines, variant ? (SIZE_LABEL[variant.size] ?? variant.size) : undefined);
  const specs = [
    FABRIC_LABEL,
    product.yarnCount && /^\d+\/\d+$/.test(product.yarnCount) ? `Fio ${product.yarnCount}` : '',
    product.weightGsm ? `${product.weightGsm} g/m²` : '',
    ...(product.certifications ?? []),
  ].filter(Boolean);

  return (
    <Overlay
      onClose={onClose}
      variant="responsive"
      labelledBy={titleId}
      className="bg-paper relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-w-3xl sm:rounded-2xl sm:border sm:border-mist"
    >
      {close => (
        <>
          <button
            type="button"
            onClick={close}
            aria-label="Fechar"
            className="absolute top-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-paper/90 text-ink shadow-sm hover:bg-paper"
          >
            <IconX size={18} />
          </button>

          <div className="overflow-y-auto sm:grid sm:grid-cols-2 sm:items-start">
            {images.length > 0 && (
              <div className="relative sm:sticky sm:top-0">
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={`Fotos de ${product.name}`}
                  className="scrollbar-none flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto px-4 pt-4 focus-visible:outline-2 focus-visible:outline-ink sm:scroll-px-0 sm:gap-0 sm:p-0"
                  onScroll={e => {
                    const w = (e.currentTarget.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1;
                    setPhoto(Math.min(images.length - 1, Math.round(e.currentTarget.scrollLeft / w)));
                  }}
                >
                  {images.map((src, i) => (
                    <div
                      key={src + i}
                      className="relative aspect-[4/5] w-[72%] shrink-0 snap-start overflow-hidden rounded-2xl bg-warm sm:w-full sm:rounded-none"
                    >
                      <Image
                        src={src}
                        alt={i === 0 ? product.name : ''}
                        fill
                        sizes="(min-width: 640px) 384px, 72vw"
                        className="object-cover"
                        priority={i === 0}
                      />
                    </div>
                  ))}
                </div>
                {images.length > 1 && (
                  <p
                    className="tabular-nums absolute bottom-3 left-1/2 hidden -translate-x-1/2 rounded-full bg-ink/70 px-2.5 py-1 text-[11px] font-semibold text-paper sm:block"
                    aria-hidden="true"
                  >
                    {photo + 1} / {images.length}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-col gap-5 px-5 pt-5 pb-4">
              <div>
                <h2 id={titleId} className="font-display pr-10 text-2xl leading-tight text-ink">
                  {product.name}
                </h2>
                <p className="tabular-nums mt-1 text-[15px] font-semibold text-ink">{formatCurrency(product.price)}</p>
                <ul className="mt-3 flex flex-wrap gap-1.5">
                  {specs.map(s => (
                    <li key={s} className="rounded-full bg-warm px-2.5 py-1 text-[11px] font-semibold text-mid">
                      {s}
                    </li>
                  ))}
                </ul>
                {product.description && (
                  <p className="mt-4 text-[14px] leading-relaxed whitespace-pre-line text-ink/80">
                    {product.description}
                  </p>
                )}
              </div>

              <fieldset>
                <legend className="mb-2 text-[12px] font-semibold text-mid">
                  {product.variants.length === 1 ? 'Opção' : 'Escolha a opção'}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map(v => {
                    const n = left(v.id);
                    const out = n !== undefined && n <= 0;
                    const on = chosen === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={out}
                        aria-pressed={on}
                        onClick={() => {
                          setChosen(v.id);
                          setError('');
                        }}
                        className={`border inline-flex min-h-11 items-center gap-2 rounded-full pr-3.5 pl-2.5 text-[12.5px] transition-colors disabled:line-through disabled:opacity-40 ${on ? 'border-ink bg-ink text-paper' : 'border-mist text-ink hover:border-ink'}`}
                      >
                        {v.color && /^#/.test(v.color) && (
                          <span
                            aria-hidden="true"
                            className="border h-4 w-4 rounded-full border-black/10"
                            style={{ background: v.color }}
                          />
                        )}
                        {variantLabel(v)}
                        {out ? ' · esgotado' : ''}
                      </button>
                    );
                  })}
                </div>
                {chosenLeft !== undefined && chosenLeft > 0 && chosenLeft <= 3 && (
                  <p className="mt-2 text-[12px] font-semibold text-amber-700">Só restam {chosenLeft}</p>
                )}
              </fieldset>

              {measures && <SizeMeasures line={measures} note={packageNote} />}

              {isBeddingSet && pillowcaseOptions.length > 0 && (
                <PillowcaseChooser
                  options={pillowcaseOptions}
                  value={swapSku}
                  onChange={sku => {
                    setSwapSku(sku);
                    setError('');
                  }}
                  fronhaCount={getPillowcaseCount(size)}
                  defaultImage={images[0]}
                />
              )}
            </div>
          </div>

          <div className="border-mist shrink-0 border-t px-5 py-4">
            {error && (
              <p role="alert" className="mb-3 text-[13px] text-red-700">
                {error}
              </p>
            )}
            <div className="flex items-center gap-3">
              <div
                className="border border-mist bg-paper flex shrink-0 items-center rounded-full"
                role="group"
                aria-label="Quantidade"
              >
                <button
                  type="button"
                  onClick={() => setQty(q => Math.max(1, Math.min(q, maxQty) - 1))}
                  disabled={shownQty <= 1}
                  aria-label="Diminuir"
                  className="h-12 w-11 text-mid hover:text-ink disabled:opacity-35"
                >
                  −
                </button>
                <span className="tabular-nums w-7 text-center text-[14px] font-semibold" aria-live="polite">
                  {shownQty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty(q => Math.min(maxQty, q + 1))}
                  disabled={shownQty >= maxQty}
                  aria-label="Aumentar"
                  className="h-12 w-11 text-mid hover:text-ink disabled:opacity-35"
                >
                  +
                </button>
              </div>
              <button
                type="button"
                disabled={!chosen || soldOut || adding}
                onClick={async () => {
                  setAdding(true);
                  setError('');
                  const r = await onAdd(chosen, { swapSku, quantity: shownQty });
                  setAdding(false);
                  if (r === true) close();
                  else setError(r);
                }}
                className="h-12 flex-1 rounded-full bg-ink text-sm font-semibold text-paper transition-colors hover:bg-clay disabled:opacity-40"
              >
                {adding
                  ? 'Adicionando…'
                  : soldOut
                    ? 'Esgotado'
                    : chosen
                      ? `Adicionar · ${formatCurrency(product.price * shownQty)}`
                      : 'Escolha uma opção'}
              </button>
            </div>
          </div>
        </>
      )}
    </Overlay>
  );
}
