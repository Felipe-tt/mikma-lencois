import { variantLabel } from '@/lib/catalog/variantLabel';

import type { StockModel } from './stockModel';
import type { InventoryItem } from './stockShared';

// Uma linha da contagem: nome, menos, número e mais.
export function CountRow({ f, item, idx }: { f: StockModel; item: InventoryItem; idx: number }) {
  const { countDraft, setCountDraft } = f;
  const val = countDraft[item.id] ?? item.quantity;
  const changed = val !== item.quantity;
  return (
    <div
      className={`flex items-center gap-2 px-4 py-3 transition-colors duration-200 ${changed ? 'bg-clay/[0.06]' : ''} ${idx !== 0 ? 'border-mist border-t' : ''}`}
    >
      {/* Nome inteiro (cortado em "Lençol Casal Malha Bra…" não dava
                    para saber qual peça contar) e o número de antes quando muda:
                    a pessoa vê o que vai ser salvo. */}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[14px]">{item.productName}</p>
        <p className="text-[15px] text-faint sm:text-[12px]">{variantLabel(item.variant)}</p>
        {changed && (
          <p className="mt-0.5 text-[13px] font-semibold text-clay-d sm:text-[12px] dark:text-clay">
            Antes: {item.quantity.toLocaleString('pt-BR')}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={() => setCountDraft(d => ({ ...d, [item.id]: Math.max(0, val - 1) }))}
          aria-label={`Tirar 1 de ${item.productName}`}
          className="border border-mist bg-white flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold text-mid transition-[background-color,transform] duration-100 active:scale-95 active:bg-warm dark:bg-warm"
        >
          <span aria-hidden="true">−</span>
        </button>
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={val}
          aria-label={`Quantidade em mãos de ${item.productName}, ${variantLabel(item.variant)}`}
          // Ao tocar, o número fica selecionado: digitar a contagem troca o valor
          // em vez de grudar no que estava ("5" virava "57").
          onFocus={e => e.currentTarget.select()}
          enterKeyHint="next"
          data-contagem
          // O teclado do celular mostra "Próximo": agora ele leva ao
          // item de baixo, já selecionado (antes não fazia nada). No
          // último, vai para o Salvar.
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            const allInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-contagem]'));
            const nextInput = allInputs[allInputs.indexOf(e.currentTarget) + 1];
            if (nextInput) {
              nextInput.focus();
              nextInput.scrollIntoView({ block: 'nearest' });
            } else document.getElementById('salvar-contagem')?.focus();
          }}
          onChange={e => setCountDraft(d => ({ ...d, [item.id]: Number(e.target.value) }))}
          className="border-mist bg-white tabular-nums h-11 w-14 border-y text-center font-bold text-ink focus:ring-2 focus:ring-clay-l/20 focus:outline-none dark:bg-warm"
        />
        <button
          type="button"
          onClick={() => setCountDraft(d => ({ ...d, [item.id]: val + 1 }))}
          aria-label={`Somar 1 a ${item.productName}`}
          className="border border-mist bg-white flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold text-mid transition-[background-color,transform] duration-100 active:scale-95 active:bg-warm dark:bg-warm"
        >
          <span aria-hidden="true">+</span>
        </button>
      </div>
    </div>
  );
}
