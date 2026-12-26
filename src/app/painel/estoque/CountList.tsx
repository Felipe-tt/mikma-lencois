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
      {/* Barra cheia no fim da lista, sem sobrepor nada: com a lista curta
          ela fica logo depois da última peça; com a lista comprida gruda
          acima da barra de baixo (above-panel-tabbar) e as linhas passam
          por trás dela, em vez de o botão solto tapar o + de uma peça. */}
      <div className="above-panel-tabbar border-mist sticky z-10 flex justify-end rounded-b-xl border-t bg-paper/95 px-4 py-3 backdrop-blur-md">
        <button
          id="salvar-contagem"
          onClick={saveCount}
          aria-disabled={savingCount || undefined}
          aria-busy={savingCount}
          className="btn-sending flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-paper shadow-lg transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97] aria-disabled:active:scale-100 sm:text-[13px]"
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
