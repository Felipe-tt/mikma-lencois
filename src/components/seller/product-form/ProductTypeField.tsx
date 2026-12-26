import { Stepper } from '@/components/ui/Stepper';
import { CATEGORIES, SIZES, SIZE_LABEL } from '@/lib/catalog/productOptions';
import { vibrate } from '@/lib/shared/haptics';

import type { ProductFormModel } from './productForm';

// Que produto é: categoria, tamanho e fronhas.
export function ProductTypeField({ f }: { f: ProductFormModel }) {
  const {
    category,
    setCategory,
    size,
    setSize,
    fronhaOverride,
    setFronhaOverride,
    fronhaCount,
    setFronhaCount,
    fronhaOpen,
    setFronhaOpen,
  } = f;
  return (
    <>
      <div>
        <label id={f.fid('categoria-label')} className="label">
          Tipo de produto
        </label>
        <div role="group" aria-labelledby={f.fid('categoria-label')} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CATEGORIES.map(c => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => {
                vibrate();
                setCategory(c);
              }}
              className={`border min-h-[52px] rounded-xl px-3 text-[15px] font-semibold transition-colors sm:text-[14px] ${
                category === c
                  ? 'border-ink bg-ink text-paper'
                  : 'border-mist bg-paper text-mid hover:border-clay/50 hover:text-clay'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label id={f.fid('tamanho-label')} className="label">
          Tamanho
        </label>
        <div role="group" aria-labelledby={f.fid('tamanho-label')} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {SIZES.map(s => (
            <button
              key={s}
              type="button"
              aria-pressed={size === s}
              onClick={() => {
                vibrate();
                setSize(s);
              }}
              className={`border min-h-[52px] rounded-xl text-[15px] font-semibold transition-colors sm:text-[14px] ${
                size === s
                  ? 'border-ink bg-ink text-paper'
                  : 'border-mist bg-paper text-mid hover:border-clay/50 hover:text-clay'
              }`}
            >
              {SIZE_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {category === 'Jogos de cama' &&
        (fronhaOpen ? (
          <div>
            <label id={f.fid('fronhas-label')} className="label">
              Quantas fronhas vêm no jogo?
            </label>
            <Stepper
              labelledBy={f.fid('fronhas-label')}
              value={fronhaCount}
              min={1}
              max={10}
              onChange={setFronhaCount}
            />
            <p className="mt-1.5 text-[15px] text-faint sm:text-[11.5px]">
              Padrão: berço e solteiro com 1, casal, queen e king com 2.
              {fronhaOverride !== null && (
                <button
                  type="button"
                  onClick={() => {
                    setFronhaOverride(null);
                    setFronhaOpen(false);
                  }}
                  className="mt-1 block min-h-12 text-[15px] font-semibold text-clay underline underline-offset-2 sm:mt-0 sm:ml-1 sm:inline sm:min-h-0 sm:text-[11.5px]"
                >
                  Voltar ao padrão
                </button>
              )}
            </p>
          </div>
        ) : (
          <p className="text-[15px] text-mid sm:text-[13px]">
            Vem com{' '}
            <strong className="text-ink">
              {fronhaCount} {fronhaCount === 1 ? 'fronha' : 'fronhas'}
            </strong>
            .{' '}
            <button
              type="button"
              onClick={() => setFronhaOpen(true)}
              className="font-semibold text-clay underline underline-offset-2"
            >
              Mudar
            </button>
          </p>
        ))}
    </>
  );
}
