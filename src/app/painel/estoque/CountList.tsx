import { BusyLabel } from '@/components/ui/BusyLabel';
import { Rolling } from '@/components/ui/Rolling';

import { CountRow } from './CountRow';
import type { StockModel } from './stockModel';

// Modo contagem: as linhas e o botão Salvar contagem.
export function CountList({ f }: { f: StockModel }) {
  const { savingCount, filtered, changedCount, saveCount } = f;
  return (
    <div className="border border-mist bg-paper rounded-xl">
      {filtered.map((item, idx) => (
        <CountRow key={item.id} f={f} item={item} idx={idx} />
      ))}
      {/* above-panel-tabbar: no celular fica acima da barra de baixo
              (antes "sticky bottom-4" nunca grudava, o main rolava junto). */}
      {/* Linha vazia do tamanho do botão: antes o "Salvar contagem"
              ficava em cima do último item e escondia o + dele. */}
      <div aria-hidden="true" className="h-[72px]" />
      <div className="above-panel-tabbar pointer-events-none sticky z-10 -mt-[72px] flex justify-end px-4 py-3 [&>*]:pointer-events-auto">
        <button
          id="salvar-contagem"
          onClick={saveCount}
          disabled={savingCount}
          aria-busy={savingCount}
          className="flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-paper shadow-lg transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] disabled:opacity-50 sm:text-[13px]"
        >
          <BusyLabel
            busy={savingCount}
            spinner="light"
            busyText="Salvando…"
            idle={
              <span>
                Salvar contagem
                {changedCount > 0 && (
                  <>
                    {' '}
                    (<Rolling value={changedCount} className="tabular-nums" />)
                  </>
                )}
              </span>
            }
          />
        </button>
      </div>
    </div>
  );
}
