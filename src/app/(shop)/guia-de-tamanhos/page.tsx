import type { Metadata } from 'next';

import { SizeGuideCalculator } from '@/components/product/SizeGuideCalculator';
import { getCatalog } from '@/lib/catalog/catalog';
import { parseMattressWidthsFromSizeGuide } from '@/lib/catalog/mattressSizeMatch';
import { measuresNote } from '@/lib/catalog/measures';
import { shareMeta } from '@/lib/content/seo';
import { getStoreSettings } from '@/lib/settings/settings';
import { packageContents, parseTable } from '@/lib/shipping/packageContents';
import type { Product } from '@/types';

async function getActiveProducts(): Promise<Product[]> {
  try {
    return await getCatalog();
  } catch {
    return [];
  }
}

const GUIDE_DESCRIPTION =
  'Não sabe se seu colchão é Solteiro, Casal, Queen ou King? Informe as medidas e a gente te mostra o tamanho certo, sem achismo.';

// Sem o "| Mikma Lençóis" no título: o template do layout já adiciona
// (antes saía "… | Mikma Lençóis | Mikma Lençóis").
export const metadata: Metadata = {
  title: 'Guia de tamanhos: qual lençol comprar',
  description: GUIDE_DESCRIPTION,
  alternates: { canonical: '/guia-de-tamanhos' },
  ...shareMeta({ title: 'Guia de tamanhos', description: GUIDE_DESCRIPTION, path: '/guia-de-tamanhos' }),
};

export default async function SizeGuidePage() {
  const [products, settings] = await Promise.all([getActiveProducts(), getStoreSettings()]);
  const widths = parseMattressWidthsFromSizeGuide(settings.sizeGuideRows);
  // A mesma tabela do cartão de medidas da página do produto (Configurações).
  const table = parseTable(settings.sizeGuideColumns, settings.sizeGuideRows);
  const lines = packageContents(table.columns, table.rows);
  const note = measuresNote(settings.sizeGuideNote);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14 xl:max-w-6xl amplo:max-w-7xl">
      <p className="mb-3 text-center text-[13px] text-faint">Guia de tamanhos</p>
      <h1 className="font-display mb-4 text-center text-[clamp(2rem,6vw,3.2rem)] leading-[1.05] font-normal tracking-[-0.02em] text-balance text-ink">
        Qual lençol é o certo pro seu colchão?
      </h1>
      <p className="mx-auto mb-10 max-w-[52ch] text-center text-[15px] leading-relaxed text-mid">
        Meça a largura do colchão (não da cama) e a gente te diz exatamente qual tamanho comprar, sem chute.
      </p>

      {/* Em tela larga, a calculadora e a tabela lado a lado: tudo à vista. */}
      <div className={lines.length > 0 ? 'xl:grid xl:grid-cols-2 xl:items-start xl:gap-16' : 'mx-auto max-w-3xl'}>
        <SizeGuideCalculator products={products} widths={widths} lines={lines} note={note} />

        {/* Todas as medidas de uma vez, para quem já sabe o colchão e só quer
          conferir. Lista e não tabela larga: no celular nada corta. */}
        {lines.length > 0 && (
          <section
            aria-labelledby="todas-medidas"
            className="border-mist mt-14 border-t pt-10 xl:mt-0 xl:border-t-0 xl:pt-1"
          >
            <h2 id="todas-medidas" className="font-display mb-1 text-[1.6rem] leading-tight font-normal text-ink">
              Medidas de cada tamanho
            </h2>
            <p className="mb-6 text-[13px] text-mid">Em centímetros: largura × comprimento do colchão.</p>
            <dl className="border-mist divide-y divide-mist border-y">
              {lines.map(line => (
                <div
                  key={line.size}
                  className="grid gap-1 py-4 sm:grid-cols-[10rem_1fr] sm:gap-6 xl:grid-cols-[7rem_1fr]"
                >
                  <dt className="text-[15px] font-semibold text-ink">{line.title}</dt>
                  <dd className="flex flex-col gap-1 text-[14px] text-mid">
                    {line.pieces.map((piece, i) => (
                      <span key={i}>
                        {piece.kind === 'lencol' ? 'Lençol' : `${piece.qty ? `${piece.qty} ` : ''}${piece.label}`}:{' '}
                        <span className="tabular-nums font-medium whitespace-nowrap text-ink">
                          {[piece.dims.l, piece.dims.c]
                            .filter(n => n !== undefined)
                            .map(n => String(n).replace('.', ','))
                            .join(' × ')}{' '}
                          cm
                        </span>
                        {piece.kind === 'lencol' && piece.dims.a ? (
                          <>, colchão de até {String(piece.dims.a).replace('.', ',')} cm de altura</>
                        ) : null}
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
            {note && <p className="mt-4 text-[12px] leading-snug text-faint">{note}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
