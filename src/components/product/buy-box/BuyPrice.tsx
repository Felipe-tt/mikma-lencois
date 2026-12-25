import { PixIcon } from '@/components/ui/PixIcon';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import { StaffPriceInsight } from '../StaffPriceInsight';
import type { BuyBoxModel } from './buyBoxModel';

// Preço no cartão, parcelas, PIX e quanto falta para o desconto.
export function BuyPrice({ f }: { f: BuyBoxModel }) {
  const { product, qty, maxInstall, installVal, cardTotal, pixTotal } = f;
  return (
    <>
      {/* Preço: o do cartão é o preço cheio e o PIX aparece como desconto
            sobre ele (Lei 10.962/2004, art. 5º-A, da Lei 13.455/2017: o
            desconto pela forma de pagamento é informado antes). Assim
            ninguém acha que o preço "sobe" no cartão. */}
      <div>
        <p className="font-display tabular-nums text-[2rem] leading-none font-normal tracking-[-0.02em] text-ink">
          <StaffPriceInsight productId={product.id}>
            <Rolling value={cardTotal}>{formatCurrency(cardTotal)}</Rolling>
          </StaffPriceInsight>
        </p>
        <p className="mt-1.5 text-[12px] text-mid">
          {maxInstall > 1 ? (
            <>
              em até{' '}
              <strong className="tabular-nums text-ink">
                {maxInstall}x de <Rolling value={installVal}>{formatCurrency(installVal)}</Rolling>
              </strong>{' '}
              sem juros no cartão
            </>
          ) : (
            'à vista no cartão'
          )}
        </p>
        <p className="border mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-[12.5px] leading-snug text-mid">
          <PixIcon size={14} className="shrink-0" />
          <span>
            <strong className="tabular-nums text-[15px] text-ink">
              <Rolling value={pixTotal}>{formatCurrency(pixTotal)}</Rolling>
            </strong>{' '}
            no PIX
          </span>
          {cardTotal > pixTotal && (
            <span className="tabular-nums font-semibold text-emerald-800">
              economize <Rolling value={cardTotal - pixTotal}>{formatCurrency(cardTotal - pixTotal)}</Rolling>
            </span>
          )}
        </p>
        {/* A linha existe desde a 1ª unidade (vazia): antes ela surgia no
              primeiro "+" e empurrava o próprio "+" 20 px para baixo do dedo. */}
        <p
          aria-hidden={qty > 1 ? undefined : true}
          className={`tabular-nums mt-1.5 text-[11.5px] text-faint transition-opacity duration-150 ${qty > 1 ? '' : 'opacity-0'}`}
        >
          {qty > 1 ? <>Total de {qty} unidades</> : '\u00a0'}
        </p>
      </div>
    </>
  );
}
