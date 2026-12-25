import Link from 'next/link';

import { IconCheck } from '@/components/ui/Icon';

import type { CsvImportModel } from './csvImportModel';

// Já publicados a partir de rascunho (histórico rápido).
export function PublishedDrafts({ f }: { f: CsvImportModel }) {
  const { publishedDrafts } = f;
  return (
    <>
      {publishedDrafts.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-bold tracking-[0.02em] text-ink sm:text-[13px]">Publicados recentemente</h2>
          </div>
          <div className="flex flex-col gap-2">
            {publishedDrafts.map(d => (
              <div
                key={d.id}
                className="border border-mist flex items-center justify-between rounded-xl bg-warm/40 p-3 text-[15px] sm:text-[12px]"
              >
                <span className="flex items-center gap-2 text-ink">
                  <IconCheck size={12} className="text-green-600" /> {d.name}
                </span>
                {d.publishedProductId && (
                  <Link href="/painel/produtos" className="font-semibold text-clay hover:text-clay-d">
                    Ver na lista de produtos
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
