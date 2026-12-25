import { StockAlert } from '@/components/product/StockAlert';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';

import type { BuyBoxModel } from './buyBoxModel';

// Estoque da variação e o aviso de quando voltar.
export function StockStatus({ f }: { f: BuyBoxModel }) {
  const { product, selectedVariant, outOfStock, alertVariants, canAlert, urgency } = f;
  return (
    <>
      {/* Estoque */}
      {/* Última unidade: a cor e o peso do texto já avisam. O aviso
            piscava três vezes ao abrir a página, sem a pessoa ter feito
            nada, e chamava mais atenção que o preço. */}
      <div className="-mt-1 flex items-center gap-2">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${outOfStock ? 'bg-red-400' : urgency?.level === 'critical' ? 'bg-clay' : urgency?.level === 'warning' ? 'bg-amber-400' : 'bg-green-500'}`}
        />
        <span
          className={`text-[12px] font-medium ${urgency?.level === 'critical' ? 'font-semibold text-clay' : 'text-mid'}`}
        >
          {outOfStock ? 'Fora de estoque' : urgency ? urgency.text : 'Em estoque'}
        </span>
      </div>

      {canAlert && (
        <StockAlert
          // Trocou de variação esgotada: o aviso já vem nela.
          key={selectedVariant?.id}
          productId={product.id}
          defaultVariantId={selectedVariant?.id}
          options={alertVariants.map(v => ({
            id: v.id,
            label: [SIZE_LABEL[v.size] ?? v.size, v.colorName].filter(Boolean).join(' · '),
          }))}
        />
      )}
    </>
  );
}
