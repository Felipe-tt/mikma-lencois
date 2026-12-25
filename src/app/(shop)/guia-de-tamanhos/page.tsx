import type { Metadata } from 'next';

import { SizeGuideCalculator } from '@/components/product/SizeGuideCalculator';
import { getCatalog } from '@/lib/catalog/catalog';
import { parseMattressWidthsFromSizeGuide } from '@/lib/catalog/mattressSizeMatch';
import { shareMeta } from '@/lib/content/seo';
import { getStoreSettings } from '@/lib/settings/settings';
import type { Product } from '@/types';

async function getActiveProducts(): Promise<Product[]> {
  try {
    return await getCatalog();
  } catch {
    return [];
  }
}

const GUIA_DESCRIPTION =
  'Não sabe se seu colchão é Solteiro, Casal, Queen ou King? Informe as medidas e a gente te mostra o tamanho certo, sem achismo.';

// Sem o "| Mikma Lençóis" no título: o template do layout já adiciona
// (antes saía "… | Mikma Lençóis | Mikma Lençóis").
export const metadata: Metadata = {
  title: 'Guia de tamanhos: qual lençol comprar',
  description: GUIA_DESCRIPTION,
  alternates: { canonical: '/guia-de-tamanhos' },
  ...shareMeta({ title: 'Guia de tamanhos', description: GUIA_DESCRIPTION, path: '/guia-de-tamanhos' }),
};

export default async function GuiaDeTamanhosPage() {
  const [products, settings] = await Promise.all([getActiveProducts(), getStoreSettings()]);
  const widths = parseMattressWidthsFromSizeGuide(settings.sizeGuideRows);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <p className="mb-4 text-center text-[11px] font-semibold tracking-[0.25em] text-faint uppercase">
        Guia de tamanhos
      </p>
      <h1 className="font-display mb-4 text-center text-[clamp(2rem,6vw,3.2rem)] leading-[1.05] font-normal tracking-[-0.02em] text-ink">
        Qual lençol é o certo pro seu colchão?
      </h1>
      <p className="mx-auto mb-10 max-w-[52ch] text-center text-[15px] leading-relaxed text-mid">
        Meça a largura do colchão (não da cama) e a gente te diz exatamente qual tamanho comprar, sem chute.
      </p>

      <SizeGuideCalculator products={products} widths={widths} />
    </div>
  );
}
