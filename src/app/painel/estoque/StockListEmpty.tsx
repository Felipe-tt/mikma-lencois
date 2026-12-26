import Link from 'next/link';

import { IconBox } from '@/components/ui/Icon';

import type { StockModel } from './stockModel';

// Lista vazia: sem resultado na busca ou estoque sem produto.
export function StockListEmpty({ f }: { f: StockModel }) {
  const { search, setSearch } = f;
  return (
    <div className="border border-mist bg-paper rounded-xl py-16 text-center">
      <IconBox size={40} className="mx-auto mb-3 text-mist" />
      <p className="text-[15px] text-mid">
        {search ? `Nenhum produto com "${search}".` : 'Nenhum produto no estoque ainda.'}
      </p>
      {search && (
        <button
          type="button"
          onClick={() => setSearch('')}
          className="mt-2 inline-flex min-h-12 items-center px-3 text-[15px] font-semibold text-clay-d underline underline-offset-2 sm:text-[14px] dark:text-clay"
        >
          Apagar a busca
        </button>
      )}
      {!search && (
        <Link
          href="/painel/produtos/novo"
          className="mt-3 inline-block text-[15px] font-semibold text-clay sm:text-[12px]"
        >
          Adicionar produto
        </Link>
      )}
    </div>
  );
}
