import Link from 'next/link';

import { SizeMeasures } from '@/components/product/SizeMeasures';
import { formatColorName } from '@/lib/catalog/colorNameMatch';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';

import type { BuyBoxModel } from './buyBoxModel';

// Tamanho e cor, com o que vem no pacote.
export function VariantPicker({ f }: { f: BuyBoxModel }) {
  const {
    product,
    packageNote,
    selectedVariantId,
    setSelectedVariantId,
    setQty,
    sizesVary,
    colorsVary,
    sizeMatters,
    variantLabel,
    packageLine,
    getStock,
  } = f;
  return (
    <>
      {/* Variante */}
      <div className="border-mist border-t pt-5">
        {product.variants.length === 1 ? (
          // Uma variação só (o normal: cada produto é um tamanho): nada a
          // escolher, então nada de botão. O tamanho e a cor aparecem como texto.
          (() => {
            const v = product.variants[0];
            const color = v.colorName ? formatColorName(v.colorName) : '';
            const size = v.size === 'unico' ? '' : (SIZE_LABEL[v.size] ?? v.size);
            return (
              <div className="flex items-baseline justify-between gap-3">
                <p className="flex items-baseline gap-2.5">
                  <span className="label">{size ? 'Tamanho' : 'Cor'}</span>
                  <span className="text-[15px] font-semibold text-ink">{size || color}</span>
                </p>
                {size && color && (
                  <p className="text-[12px] text-mid">
                    Cor: <span className="font-medium text-ink">{color}</span>
                  </p>
                )}
              </div>
            );
          })()
        ) : (
          <>
            {/* Só o que varia vai no botão: com uma cor só, "Casal" em vez de
                  "Casal · Bege" (a cor aparece uma vez, ao lado do título). */}
            {(() => {
              const fixedColor =
                !colorsVary && product.variants[0]?.colorName ? formatColorName(product.variants[0].colorName) : '';
              return (
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <p className="label">
                    {sizesVary && colorsVary ? 'Tamanho e cor' : colorsVary || !sizeMatters ? 'Cor' : 'Tamanho'}
                  </p>
                  {fixedColor && sizeMatters && (
                    <p className="text-[12px] text-mid">
                      Cor: <span className="font-medium text-ink">{fixedColor}</span>
                    </p>
                  )}
                </div>
              );
            })()}
            <div className="flex flex-wrap gap-2">
              {product.variants.map(variant => {
                const stock = getStock(variant);
                const isSelected = variant.id === selectedVariantId;
                const unavailable = stock === 0;
                return (
                  <button
                    key={variant.id}
                    // Esgotada também se escolhe: é assim que o "avise-me"
                    // daquela variação aparece. O comprar fica desligado.
                    onClick={() => {
                      setSelectedVariantId(variant.id);
                      setQty(1);
                    }}
                    title={unavailable ? 'Esgotado: escolha para ser avisado' : undefined}
                    aria-label={unavailable ? `${variantLabel(variant)} (esgotado)` : undefined}
                    aria-pressed={isSelected}
                    className={[
                      // 44px de altura (toque no celular); a troca de cor é
                      // curta e o aperto dá um leve "afundar".
                      'relative min-h-11 rounded-full border px-4 py-2.5 text-[13px] font-medium transition-[background-color,border-color,color,scale] duration-150 ease-out active:scale-[0.97]',
                      isSelected && unavailable
                        ? 'border-ink bg-warm text-faint'
                        : isSelected
                          ? 'border-ink bg-ink text-paper'
                          : unavailable
                            ? 'border-mist text-faint hover:border-ink/40'
                            : 'border-mist text-mid hover:border-ink/50 hover:text-ink',
                    ].join(' ')}
                  >
                    {unavailable && (
                      <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-full">
                        <span className="absolute top-[calc(50%-0.5px)] left-0 h-px w-[141%] origin-left translate-x-[-10%] rotate-[-27deg] bg-mist" />
                      </span>
                    )}
                    <span className="inline-flex items-center gap-2">{variantLabel(variant)}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {/* O que vem no pacote do tamanho escolhido (cartão da embalagem). */}
        {packageLine ? (
          <SizeMeasures line={packageLine} note={packageNote} />
        ) : (
          // Inline: o pontilhado acompanha só o texto, não a largura toda.
          <p className="mt-2.5 text-[11.5px] text-pretty">
            <Link
              href="/guia-de-tamanhos"
              className="relative border-b border-dotted border-faint-l text-faint transition-colors before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:border-clay hover:text-clay"
            >
              Não sabe seu tamanho? Meça o colchão e a gente te diz
            </Link>
          </p>
        )}
      </div>
    </>
  );
}
