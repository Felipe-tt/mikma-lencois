import { IconAlert } from '@/components/ui/Icon';
import { FABRIC_LABEL } from '@/lib/catalog/productOptions';

import { FormSection } from './FormSection';
import { ProductColorField } from './ProductColorField';
import type { ProductFormModel } from './productForm';
import { ProductMoreFields } from './ProductMoreFields';
import { ProductNameField } from './ProductNameField';
import { ProductPhotosField } from './ProductPhotosField';
import { ProductPriceField } from './ProductPriceField';
import { ProductTypeField } from './ProductTypeField';
import { ProductVisibilityField } from './ProductVisibilityField';

// Edição: todos os campos numa página só.
export function ProductEditLayout({ f }: { f: ProductFormModel }) {
  const { isEdit, orphanedWithStock } = f;
  return (
    <div className="flex flex-col gap-8">
      <FormSection step={1} title="Fotos do produto" hint="A primeira foto é a capa da loja.">
        <ProductPhotosField f={f} />
      </FormSection>

      <FormSection step={2} title="Que produto é esse?">
        <ProductTypeField f={f} />
        <ProductNameField f={f} />
        <ProductPriceField f={f} />
        <ProductMoreFields f={f} />
      </FormSection>

      <FormSection step={3} title="Cor e estoque" hint={FABRIC_LABEL}>
        <ProductColorField f={f} />
      </FormSection>

      <FormSection step={4} title="Aparecer na loja">
        <ProductVisibilityField f={f} />
      </FormSection>

      {/* ── Aviso: variações removidas que ainda têm estoque ── */}
      {isEdit && orphanedWithStock.length > 0 && (
        <div className="border -mt-2 flex items-start gap-2.5 rounded-[4px] border-amber-300 bg-amber-50 px-4 py-3">
          <IconAlert
            strokeWidth={2}
            strokeLinecap="butt"
            strokeLinejoin="miter"
            className="mt-0.5 shrink-0 text-amber-600"
          />
          <p className="text-[15px] leading-relaxed text-amber-800 sm:text-[12px]">
            {orphanedWithStock.length === 1
              ? 'Uma variação removida ainda tem estoque cadastrado.'
              : `${orphanedWithStock.length} variações removidas ainda têm estoque cadastrado.`}{' '}
            Ao salvar, esse estoque será apagado.
          </p>
        </div>
      )}
    </div>
  );
}
