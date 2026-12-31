import { BrandLogo } from '@/components/BrandLogo';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { sitePriceCents } from '@/lib/catalog/sitePrice';
import { parseBRL } from '@/lib/shared/parseBRL';
import { formatCurrency } from '@/lib/utils/format';

import { FormSection } from './FormSection';
import { ProductColorField } from './ProductColorField';
import type { ProductFormModel } from './productForm';
import { ProductMoreFields } from './ProductMoreFields';
import { ProductNameField } from './ProductNameField';
import { ProductPhotosField } from './ProductPhotosField';
import { ProductPriceField } from './ProductPriceField';
import { ProductTypeField } from './ProductTypeField';
import { ProductVisibilityField } from './ProductVisibilityField';

// Produto novo: uma etapa por tela.
export function ProductWizard({ f }: { f: ProductFormModel }) {
  const { name, price, images, wizardStep, priceValid, category, size, rows, weightKg, setWizardStep } = f;
  const stockTotal = rows.reduce((n, r) => n + r.qty, 0);
  return (
    <div
      key={wizardStep}
      className="flex flex-col gap-5 motion-safe:animate-fade-in motion-safe:[animation-duration:180ms]"
    >
      {wizardStep === 1 && (
        <FormSection step={1} title="Fotos do produto" hint="A primeira foto é a capa da loja.">
          <ProductPhotosField f={f} />
        </FormSection>
      )}
      {wizardStep === 2 && (
        <FormSection step={2} title="Que produto é esse?">
          <ProductTypeField f={f} />
        </FormSection>
      )}
      {wizardStep === 3 && (
        <FormSection step={3} title="Nome, preço e cor">
          <ProductNameField f={f} />
          <ProductPriceField f={f} />
          <div>
            <ProductColorField f={f} />
          </div>
        </FormSection>
      )}
      {wizardStep === 4 && (
        <FormSection step={4} title="Confira antes de publicar">
          {/* ── Prévia ao vivo — pra quem não é técnico, ver como vai
                aparecer pro cliente é mais confiável que confiar nos
                campos abstratos do formulário. Atualiza junto com o
                preenchimento, sem precisar publicar pra conferir. ── */}
          {(images[0] || name || price) && (
            <div>
              <p className="mb-2 text-[15px] font-semibold text-mid sm:text-[13px]">É assim que vai aparecer na loja</p>
              <div className="border border-mist bg-paper w-48 overflow-hidden rounded-xl shadow-sm sm:w-40">
                <div className="relative aspect-[3/4] bg-warm">
                  {images[0] ? (
                    <img src={images[0].dataUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <BrandLogo alt="" className="h-auto w-14 opacity-[0.12]" />
                    </div>
                  )}
                </div>
                <div className="px-2.5 pt-2.5 pb-3">
                  <p className="mb-1.5 line-clamp-2 min-h-[2.4em] text-sm leading-snug font-medium text-ink sm:text-[10.5px]">
                    {name || 'Nome do produto'}
                  </p>
                  <p className="font-display text-[1.125rem] leading-none font-normal tracking-[-0.01em] text-ink sm:text-[0.95rem]">
                    {priceValid
                      ? formatCurrency(sitePriceCents(Math.round(parseBRL(price) * 100), f.priceRule))
                      : 'R$ —'}
                  </p>
                </div>
              </div>
            </div>
          )}
          {/* O resto do que foi escolhido, para conferir sem voltar passo por passo. */}
          <div className="border border-mist bg-paper rounded-xl px-4 py-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[15px] sm:text-[13px]">
              <dt className="text-mid">Tipo</dt>
              <dd className="text-ink">
                {category}, {SIZE_LABEL[size] ?? size}
              </dd>
              <dt className="text-mid">Cor</dt>
              <dd className="text-ink">{rows.map(r => r.colorName).join(', ') || '-'}</dd>
              <dt className="text-mid">Quantidade</dt>
              <dd className="text-ink">
                {stockTotal} {stockTotal === 1 ? 'peça' : 'peças'}
              </dd>
              {weightKg && (
                <>
                  <dt className="text-mid">Peso</dt>
                  <dd className="text-ink">{weightKg.replace('.', ',')} kg</dd>
                </>
              )}
            </dl>
            <button
              type="button"
              onClick={() => setWizardStep(2)}
              className="mt-1 -mb-1 min-h-12 text-[15px] font-semibold text-clay underline underline-offset-2 hover:text-clay-d sm:text-[13px]"
            >
              Voltar para mudar
            </button>
          </div>
          <ProductMoreFields f={f} />
          <ProductVisibilityField f={f} />
        </FormSection>
      )}
    </div>
  );
}
