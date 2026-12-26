import { IconBox, IconPlusCircle } from '@/components/ui/Icon';
import { SegmentPill } from '@/components/ui/SegmentPill';

import type { StockModel } from './stockModel';

// As duas telas principais: mapa por tamanho ou vender pelas fotos.
export function ViewSwitch({ f }: { f: StockModel }) {
  const { items, mode, subview, setSubview } = f;
  return (
    <>
      {/* As duas telas principais: ver o estoque por tamanho ou vender e
          registrar chegada pelas fotos (a tela de antes). */}
      {mode === 'dia' && subview !== 'lista' && items.length > 0 && (
        <div
          role="tablist"
          aria-label="Tela do estoque"
          className="border border-mist relative mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-warm/70 p-1 lg:inline-grid lg:min-w-[420px]"
        >
          <SegmentPill
            index={subview === 'mapa' ? 0 : subview === 'grade' ? 1 : -1}
            count={2}
            inset={4}
            gap={4}
            className="bg-paper rounded-xl shadow-[0_2px_8px_-2px_rgb(30_18_8/0.25)]"
          />
          {(
            [
              ['mapa', 'Ver estoque', <IconBox key="i" size={15} />],
              ['grade', 'Vender / Chegou', <IconPlusCircle key="i" size={15} />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subview === id}
              onClick={() => setSubview(id)}
              className={`relative flex min-h-12 items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold transition-colors duration-200 sm:text-[13.5px] ${subview === id ? 'text-ink' : 'text-mid hover:text-ink'}`}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
