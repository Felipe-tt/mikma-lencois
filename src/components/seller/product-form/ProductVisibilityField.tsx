import { Checkbox } from '@/components/ui/Checkbox';

import type { ProductFormModel } from './productForm';

// Mostrar ou esconder na loja.
export function ProductVisibilityField({ f }: { f: ProductFormModel }) {
  const { isEdit, active, setActive } = f;
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <Checkbox checked={active} onChange={e => setActive(e.target.checked)} />
      <span className="text-[15px] text-mid sm:text-sm">
        {isEdit ? 'Mostrar na loja' : 'Mostrar na loja assim que salvar'}{' '}
        <span className="block text-[13px] text-faint sm:text-[11.5px]">
          {isEdit ? 'Desmarque para esconder sem apagar.' : 'Desmarque se ainda for terminar depois.'}
        </span>
      </span>
    </label>
  );
}
