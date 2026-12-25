import { PixIcon } from '@/components/ui/PixIcon';
import { Rolling } from '@/components/ui/Rolling';
import { formatCurrency } from '@/lib/utils/format';

import type { BuyBoxModel } from './buyBoxModel';

// Quantidade, com menos e mais.
export function QuantityPicker({ f }: { f: BuyBoxModel }) {
  const { pixDiscountPct, setQty, availableStock, outOfStock, qty, pixEligible, pixReachable, pixNear, pixMissing } = f;
  return (
    <>
      {/* Quantidade */}
      {!outOfStock && (
        <div className="border-mist flex items-center justify-between gap-3 border-t pt-5">
          {/* O aviso do desconto no PIX mora aqui, ao lado do "+" que faz
                ele mudar. Antes ficava acima, perto do preço, e surgia no
                "+" que passava da metade do valor: empurrava o próprio "+"
                para baixo do dedo. O espaço fica reservado desde o começo
                (só nos produtos em que o desconto dá para alcançar) e o
                valor que falta rola a cada unidade. Só fala do desconto
                quando ele está perto: "10% a partir de R$ 1.800" num item
                de R$ 189 desanimava em vez de ajudar. */}
          <div className="min-w-0">
            <p className="label">Quantidade</p>
            {pixReachable && (
              <p
                aria-live="polite"
                className="flex min-h-[28px] items-start gap-1.5 text-[11.5px] leading-[14px] text-mid"
              >
                {pixNear && <PixIcon size={14} className="animate-measure-in mt-px shrink-0" />}
                {pixEligible ? (
                  <span key="ok" className="animate-measure-in">
                    {pixDiscountPct}% off no PIX, já no preço acima
                  </span>
                ) : pixNear ? (
                  <span key="falta" className="animate-measure-in">
                    Faltam{' '}
                    <strong className="tabular-nums text-ink">
                      <Rolling value={pixMissing}>{formatCurrency(pixMissing)}</Rolling>
                    </strong>{' '}
                    para {pixDiscountPct}% off no PIX
                  </span>
                ) : null}
              </p>
            )}
          </div>
          <div className="border border-mist flex items-center overflow-hidden rounded-full">
            <button
              onClick={() => setQty(Math.max(1, qty - 1))}
              disabled={qty <= 1}
              className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-[background-color,color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30"
              aria-label="Diminuir quantidade"
            >
              −
            </button>
            <span aria-live="polite" className="tabular-nums w-10 text-center text-[13px] font-semibold text-ink">
              <span className="sr-only">Quantidade: </span>
              <Rolling value={qty} />
            </span>
            <button
              onClick={() => setQty(Math.min(availableStock, qty + 1))}
              disabled={qty >= availableStock}
              className="flex h-11 w-11 items-center justify-center rounded-full text-xl font-light text-mid transition-[background-color,color,scale] duration-150 hover:bg-warm hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30"
              aria-label="Aumentar quantidade"
            >
              +
            </button>
          </div>
        </div>
      )}
    </>
  );
}
