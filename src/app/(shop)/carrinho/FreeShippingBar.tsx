import { IconCheck } from '@/components/ui/Icon';
import { formatCurrency } from '@/lib/utils/format';

import type { CartModel } from './cartModel';

// Barra do frete grátis.
export function FreeShippingBar({ f }: { f: CartModel }) {
  const { threshold, remaining, progress, freeShip } = f;
  return (
    <>
      {/* Barra frete grátis */}
      {threshold > 0 && (
        <div className="border-mist border-b bg-warm/60">
          <div className="container-shop py-3">
            <div className="mb-2 flex items-center justify-between">
              <span className={`text-xs font-semibold ${freeShip ? 'text-ink' : 'text-mid'}`}>
                {freeShip ? (
                  <span className="flex items-center gap-1">
                    <IconCheck size={11} strokeWidth={3} strokeLinejoin="miter" className="text-clay" />
                    Frete grátis desbloqueado para este pedido
                  </span>
                ) : (
                  <>
                    <strong className="text-ink">{formatCurrency(remaining)}</strong> para frete grátis
                  </>
                )}
              </span>
              <span className="tabular-nums text-xs font-medium text-faint">{Math.round(progress)}%</span>
            </div>
            <div className="h-[3px] overflow-hidden rounded-full bg-mist/60">
              {/* transform em vez de width: a barra anda sem refazer o layout. */}
              <div
                className={`h-full origin-left rounded-full transition-[transform,background-color] duration-700 ease-out motion-reduce:duration-0 ${freeShip ? 'bg-clay' : 'bg-ink'}`}
                style={{ transform: `scaleX(${progress / 100})` }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
