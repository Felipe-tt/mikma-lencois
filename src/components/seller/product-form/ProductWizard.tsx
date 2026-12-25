import { BrandLogo } from '@/components/BrandLogo';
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
  const { name, price, images, wizardStep, priceValid } = f;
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
                  <p className="mb-1.5 line-clamp-2 min-h-[2.4em] text-[13px] leading-snug font-medium text-ink sm:text-[10.5px]">
                    {name || 'Nome do produto'}
                  </p>
                  <p className="font-display text-[1.125rem] leading-none font-normal tracking-[-0.01em] text-ink sm:text-[0.95rem]">
                    {priceValid ? formatCurrency(Math.round(parseBRL(price) * 100)) : 'R$ —'}
                  </p>
                </div>
              </div>
            </div>
          )}
          <ProductMoreFields f={f} />
          <ProductVisibilityField f={f} />
        </FormSection>
      )}
    </div>
  );
}
