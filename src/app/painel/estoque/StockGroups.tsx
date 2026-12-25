import { plural } from '@/lib/shared/plural';

import { StockItemCard } from './StockItemCard';
import type { StockModel } from './stockModel';

// Lista por produto, com o cartão de cada tamanho e cor.
export function StockGroups({ f }: { f: StockModel }) {
  const { available, groups } = f;
  return (
    <div className="flex flex-col gap-5">
      {groups.map(group => (
        <div key={group.productId}>
          {/* Nome quebra, a contagem não: antes "20" virar "19" mudava a
                  quebra das duas linhas e a lista inteira pulava ao tocar em Vendi 1. */}
          {/* Com um tamanho/cor só, o cabeçalho repetia o nome do cartão logo abaixo. */}
          {group.list.length > 1 && (
            <div className="mb-2 flex items-baseline justify-between gap-3 px-0.5">
              <p className="min-w-0 text-[15px] font-bold text-ink sm:text-[13px]">{group.productName}</p>
              <p className="tabular-nums shrink-0 text-[13px] whitespace-nowrap text-faint sm:text-[12px]">
                {group.list.length} opções ·{' '}
                {(() => {
                  const n = group.list.reduce((s, i) => s + available(i), 0);
                  return plural(n, 'peça para vender', 'peças para vender');
                })()}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-2.5">
            {group.list.map(item => (
              <StockItemCard key={item.id} f={f} item={item} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
