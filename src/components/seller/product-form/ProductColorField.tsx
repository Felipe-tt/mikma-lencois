import Link from 'next/link';

import { IconX } from '@/components/ui/Icon';
import { Stepper } from '@/components/ui/Stepper';
import { colorKey, sortBySimilarity } from '@/lib/catalog/colorNameMatch';

import { ColorNameField } from '../ColorNameField';
import type { ProductFormModel } from './productForm';
import { colorFieldKey } from './shared';

// Cor e estoque de cada tecido, com a conferência do nome da cor.
export function ProductColorField({ f }: { f: ProductFormModel }) {
  const {
    isEdit,
    rows,
    toggleFabric,
    updateRow,
    storeColors,
    setKeptTypos,
    setConfirmedNew,
    colorChecks,
    finalColorName,
    fieldError,
    fieldErr,
  } = f;
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map(r => (
        <div key={r.fabric} className="border border-mist flex flex-col gap-3 rounded-xl bg-warm/40 p-3.5">
          {rows.length > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold text-ink sm:text-[13px]">{r.fabric}</span>
              <button
                type="button"
                onClick={() => toggleFabric(r.fabric)}
                className="-my-1.5 -mr-3 flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-red-400 transition-colors hover:bg-red-50 hover:text-red-600"
                aria-label={`Remover ${r.fabric}`}
              >
                <IconX size={15} strokeWidth={2} strokeLinecap="butt" strokeLinejoin="miter" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
            <div>
              <label htmlFor={f.fid(colorFieldKey(r.fabric))} className="label">
                Nome da cor
              </label>
              <ColorNameField
                id={f.fid(colorFieldKey(r.fabric))}
                value={r.color}
                colorName={r.colorName}
                check={colorChecks[rows.indexOf(r)] ?? { state: 'ok' }}
                storeColors={sortBySimilarity(r.colorName, storeColors ?? [])}
                invalid={fieldError?.field === 'cor'}
                onChange={(hex, colorName) => updateRow(r.fabric, { color: hex, colorName })}
                onKeepTypo={() => setKeptTypos(cur => new Set(cur).add(colorKey(r.colorName)))}
                onConfirmNew={() => setConfirmedNew(cur => new Set(cur).add(colorKey(r.colorName)))}
                onBlur={() => {
                  if (r.colorName.trim()) updateRow(r.fabric, { colorName: finalColorName(r.colorName) });
                }}
              />
              {fieldErr('cor')}
            </div>

            {!isEdit && (
              <div>
                <label htmlFor={f.fid(`estoque-${r.fabric}`)} className="label">
                  Quantas peças você tem
                </label>
                <Stepper
                  id={f.fid(`estoque-${r.fabric}`)}
                  value={r.qty}
                  min={0}
                  max={9999}
                  onChange={n => updateRow(r.fabric, { qty: n })}
                />
              </div>
            )}
          </div>
          {isEdit && (
            <p className="text-[15px] text-faint sm:text-[12px]">
              A quantidade muda na tela{' '}
              <Link href="/painel/estoque" className="font-semibold text-clay underline underline-offset-2">
                Estoque
              </Link>
              .
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
