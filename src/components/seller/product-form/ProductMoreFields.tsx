import { IconChevronRight } from '@/components/ui/Icon';
import type { CATEGORIES } from '@/lib/catalog/productOptions';
import { suggestProductDescription } from '@/lib/catalog/productOptions';

import type { ProductFormModel } from './productForm';

// Mais campos: descrição, peso, etiquetas e especificações.
export function ProductMoreFields({ f }: { f: ProductFormModel }) {
  const {
    description,
    setDescription,
    category,
    tags,
    setTags,
    size,
    fronhaCount,
    moreOpen,
    setMoreOpen,
    weightKg,
    setWeightKg,
    weightEditedManually,
    setWeightEditedManually,
    setWeightTypedByHand,
    justAutoUpdatedWeight,
    setWeightsModalOpen,
    rows,
    fieldError,
    weightKgValid,
    fieldErr,
  } = f;
  return (
    <>
      {/* Como o "Mais campos" do catálogo do WhatsApp: à vista só o que
                todo produto precisa (foto, nome, preço, tamanho, cor). O peso
                já vem do tamanho; descrição e tags são opcionais. */}
      <button
        type="button"
        onClick={() => setMoreOpen(o => !o)}
        aria-expanded={moreOpen}
        className="flex min-h-12 items-center gap-1.5 self-start text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[12.5px]"
      >
        <IconChevronRight
          size={13}
          strokeWidth={2}
          strokeLinecap="butt"
          strokeLinejoin="miter"
          className={`transition-transform duration-200 ease-out ${moreOpen ? 'rotate-90' : ''}`}
        />
        <span className="text-left">
          {moreOpen ? 'Menos campos' : 'Mais campos'}
          {!moreOpen && (
            <span className="block text-sm font-normal text-faint sm:text-[11.5px]">
              Descrição, peso e palavras de busca
            </span>
          )}
        </span>
      </button>

      {moreOpen && (
        <div className="flex flex-col gap-4 motion-safe:animate-fade-down">
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3">
              <label htmlFor={f.fid('descricao')} className="label mb-0">
                Descrição <span className="font-normal text-faint normal-case">(opcional)</span>
              </label>
              {!description.trim() && (
                <button
                  type="button"
                  onClick={() =>
                    setDescription(
                      suggestProductDescription({
                        category: category as (typeof CATEGORIES)[number],
                        size,
                        fronhaCount: category === 'Jogos de cama' ? fronhaCount : undefined,
                        colorName: rows[0]?.colorName,
                      }),
                    )
                  }
                  className="text-[15px] font-semibold whitespace-nowrap text-clay hover:text-clay-d sm:text-[12px]"
                >
                  Escrever para mim
                </button>
              )}
            </div>
            <textarea
              id={f.fid('descricao')}
              value={description}
              onChange={e => setDescription(e.target.value)}
              rows={3}
              placeholder="Material, medidas, cuidados com lavagem..."
              className="input resize-none"
            />
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3">
              <label htmlFor={f.fid('peso')} className="label mb-0">
                Peso de uma peça (kg) <span className="text-red-700">*</span>
              </label>
              <button
                type="button"
                onClick={() => setWeightsModalOpen(true)}
                // Era um texto de 10px sem área de toque; agora 44px de altura sem mexer na linha.
                className="-my-3 -mr-2 inline-flex min-h-12 items-center px-2 text-[15px] font-semibold whitespace-nowrap text-clay hover:text-clay-d sm:text-[12px]"
              >
                Editar padrões
              </button>
            </div>
            <div className="relative max-w-[10rem]">
              <input
                id={f.fid('peso')}
                type="text"
                value={weightKg}
                onChange={e => {
                  setWeightKg(e.target.value);
                  setWeightEditedManually(true);
                  setWeightTypedByHand(true);
                }}
                placeholder="Ex.: 1,2"
                inputMode="decimal"
                className={`input ${(weightKg && !weightKgValid) || fieldError?.field === 'peso' ? 'border-red-400' : ''} ${justAutoUpdatedWeight ? 'border-clay/40 bg-clay/[0.06]' : ''}`}
              />
            </div>
            {!weightEditedManually && weightKg && (
              <p className="mt-1 text-[15px] text-faint sm:text-[12.5px]">
                Já vem com o peso padrão desse tamanho. Usado para calcular o frete.
              </p>
            )}
            {fieldErr('peso')}
          </div>

          <div>
            <label htmlFor={f.fid('tags')} className="label">
              Palavras para a busca{' '}
              <span className="font-normal text-faint normal-case">(opcional, separe com vírgula)</span>
            </label>
            <input
              id={f.fid('tags')}
              value={tags}
              onChange={e => setTags(e.target.value)}
              placeholder="Ex.: presente, verão"
              autoComplete="off"
              autoCapitalize="none"
              className="input"
            />
          </div>
        </div>
      )}
    </>
  );
}
