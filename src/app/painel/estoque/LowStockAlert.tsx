import { IconAlert } from '@/components/ui/Icon';

import type { StockModel } from './stockModel';
import { waitingLabel } from './waiting';

/** "1 item acabou e 2 estão quase acabando". */
export function lowStockHeadline(lowCount: number, soldOut: number): string {
  const almost = lowCount - soldOut;
  const out = soldOut === 1 ? '1 item acabou' : `${soldOut} itens acabaram`;
  if (almost === 0) return out;
  if (soldOut === 0) return almost === 1 ? '1 item está quase acabando' : `${almost} itens estão quase acabando`;
  return `${out} e ${almost} ${almost === 1 ? 'está' : 'estão'} quase acabando`;
}

// Aviso de estoque baixo antes da grade, com o atalho para a lista. Conta
// com os números desta tela, ao vivo: o aviso do Início é refeito uma vez
// por dia e pode estar atrasado.
export function LowStockAlert({ f }: { f: StockModel }) {
  const { mode, subview, setSubview, onlyLow, setOnlyLow, lowCount, soldOutCount, lowNames, waitingTotal } = f;
  return (
    <>
      {/* Aviso de estoque baixo ANTES da grade, com os nomes e um atalho pra
          lista filtrada: antes ficava no fim da página dizendo "destacados em
          amarelo abaixo", mas a grade de fotos não destaca nada. */}
      {mode === 'dia' && lowCount > 0 && (
        <div className="border mb-5 flex items-start gap-3 rounded-xl border-amber-200 bg-amber-50 px-4 py-3 sm:items-center">
          <IconAlert size={18} className="mt-0.5 shrink-0 text-amber-600 sm:mt-0" />
          <p className="min-w-0 flex-1 text-[15px] text-amber-800 sm:text-[13px]">
            <strong>{lowStockHeadline(lowCount, soldOutCount)}:</strong> {lowNames}
            {waitingTotal > 0 && (
              <span className="mt-0.5 block font-semibold">{waitingLabel(waitingTotal)} uma peça voltar</span>
            )}
          </p>
          {!(subview === 'lista' && onlyLow) && (
            <button
              type="button"
              onClick={() => {
                setSubview('lista');
                setOnlyLow(true);
              }}
              className="-my-2 -mr-2 inline-flex min-h-12 shrink-0 items-center px-2 text-[15px] font-semibold text-amber-800 underline underline-offset-2 transition-colors hover:text-amber-900 sm:text-[13px]"
            >
              Ver quais
            </button>
          )}
        </div>
      )}
    </>
  );
}
