import { FooterPreview } from '@/components/painel/preview/FooterPreview';
import { HeroPreview, FeaturedPreview, CtaPreview } from '@/components/painel/preview/HomePreview';
import { ProductTrustPreview, SizeGuidePreview } from '@/components/painel/preview/ProductPreview';
import { SobrePreview } from '@/components/painel/preview/SobrePreview';
import { PreviewModal } from '@/components/painel/PreviewModal';
import type { StoreSettings } from '@/lib/settings/storeSettings';

import type { PreviewId } from './settingsForm';

// Prévias de como cada texto fica no site.
export function SettingsPreviews({
  settings,
  preview,
  setPreview,
}: {
  settings: StoreSettings;
  preview: PreviewId | null;
  setPreview: (p: PreviewId | null) => void;
}) {
  return (
    <>
      <PreviewModal open={preview === 'hero'} onClose={() => setPreview(null)} title="Banner principal" routeLabel="/">
        <HeroPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'featured'} onClose={() => setPreview(null)} title="Destaques" routeLabel="/">
        <FeaturedPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'cta'} onClose={() => setPreview(null)} title="Chamada final" routeLabel="/">
        <CtaPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'footer'} onClose={() => setPreview(null)} title="Rodapé" routeLabel="/">
        <FooterPreview s={settings} />
      </PreviewModal>
      <PreviewModal open={preview === 'sobre'} onClose={() => setPreview(null)} title="Sobre nós" routeLabel="/sobre">
        <SobrePreview s={settings} />
      </PreviewModal>
      <PreviewModal
        open={preview === 'trust'}
        onClose={() => setPreview(null)}
        title="Garantias do produto"
        routeLabel="/produtos/[produto]"
      >
        <ProductTrustPreview s={settings} />
      </PreviewModal>
      <PreviewModal
        open={preview === 'sizeguide'}
        onClose={() => setPreview(null)}
        title="Medidas da embalagem"
        routeLabel="/produtos/[produto]"
      >
        <SizeGuidePreview s={settings} />
      </PreviewModal>
    </>
  );
}
