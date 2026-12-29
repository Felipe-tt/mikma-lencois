import { WhatsAppProvider, WhatsAppFloat } from '@/components/contact/WhatsApp';
import { CookieBanner } from '@/components/layout/CookieBanner';
import { EntradaNoLogin } from '@/components/layout/EntradaNoLogin';
import { Footer } from '@/components/layout/Footer';
import { Header } from '@/components/layout/Header';
import { LoginCheckBanner } from '@/components/layout/LoginCheckBanner';
import { MaintenanceGate } from '@/components/layout/MaintenanceGate';
import { OfflineNotice } from '@/components/layout/OfflineNotice';
import { ChristmasProvider } from '@/components/providers/ChristmasContext';
import { JsonLd } from '@/components/seo/JsonLd';
import { PageTransition } from '@/components/ui/PageTransition';
import { googleUrl } from '@/lib/content/googleProfile';
import { getGoogleRating } from '@/lib/content/googleRating';
import { storeIdentity } from '@/lib/content/legal';
import { storeLink } from '@/lib/content/storeLinks';
import { storeWhatsapp } from '@/lib/content/whatsapp';
import { pauseNotice } from '@/lib/settings/salesPause';
import { getStoreSettings } from '@/lib/settings/settings';

// Prerender parcial (cacheComponents): o layout sai no HTML estático com as
// configurações em cache (getStoreSettings). A checagem de manutenção "de
// verdade" acontece no proxy, mas uma página servida do cache da CDN não
// passa por ele: o <MaintenanceGate /> cobre esse caso no client, via fetch
// dinâmico, e redireciona pra /manutencao se necessário.

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const [s, googleRating] = await Promise.all([getStoreSettings(), getGoogleRating()]);
  const identity = storeIdentity(s);
  const siteUrl = 'https://mikma.com.br';
  // Endereço, telefone e perfis da loja, do painel. Completa a loja do layout
  // raiz (mesmo @id) e liga o site ao perfil da empresa no Google, para ele
  // saber que a página oficial é a home e não, por exemplo, os Termos.
  // Só o link https do Instagram (a regra do banco também confere).
  const instagram = storeLink('instagramUrl', s.instagramUrl);
  const storeJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    '@id': `${siteUrl}/#loja`,
    name: s.storeName || 'Mikma Lençóis',
    url: `${siteUrl}/`,
    ...(s.storePhone && { telephone: s.storePhone }),
    ...(s.storeEmail && { email: s.storeEmail }),
    address: {
      '@type': 'PostalAddress',
      ...(s.storeAddress && { streetAddress: [s.storeAddress, s.storeNumber].filter(Boolean).join(', ') }),
      addressLocality: s.storeCity?.split(',')[0].trim() || 'Blumenau',
      addressRegion: s.storeState || 'SC',
      ...(s.storeCep && { postalCode: s.storeCep }),
      addressCountry: 'BR',
    },
    // Instagram e o perfil no Google Maps: o Google entende que são a mesma loja.
    ...((instagram || googleUrl(s.googleBusinessUrl)) && {
      sameAs: [instagram, googleUrl(s.googleBusinessUrl)].filter(Boolean),
    }),
  };
  return (
    <WhatsAppProvider
      href={storeWhatsapp(s)}
      hours={s.businessHours}
      holiday={s.holidayHours}
      timeZone={s.businessHoursTimezone}
    >
      {/* data-natal: tema de Natal ligado no painel (cores no globals.css). */}
      <div className="flex min-h-screen flex-col" data-natal={s.christmasMode ? '' : undefined}>
        <JsonLd data={storeJsonLd} />
        <MaintenanceGate />
        <EntradaNoLogin />
        {/* Atalho de teclado: primeiro Tab da página pula o menu */}
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-full focus:bg-ink focus:px-5 focus:py-2.5 focus:text-[13px] focus:font-medium focus:text-paper"
        >
          Pular para o conteúdo
        </a>
        <Header
          topbarText={pauseNotice(s) ?? s.topbarText}
          freeShippingThresholdCents={s.freeShippingThresholdCents}
          christmas={s.christmasMode}
        />
        <LoginCheckBanner />
        <OfflineNotice />
        <main id="conteudo" tabIndex={-1} className="flex-1 focus:outline-none">
          <ChristmasProvider on={s.christmasMode}>
            <PageTransition>{children}</PageTransition>
          </ChristmasProvider>
        </main>
        <Footer
          storeName={s.storeName}
          storeCity={s.storeCity}
          storePhone={s.storePhone}
          storeEmail={s.storeEmail}
          instagramUrl={instagram}
          whatsappUrl={s.whatsappUrl}
          tagline={s.storeSlogan}
          legalName={identity.legalName}
          cnpj={identity.cnpj}
          address={identity.address}
          businessHours={s.businessHours}
          businessHoursTimezone={s.businessHoursTimezone}
          holidayHours={s.holidayHours}
          salesPaused={!!pauseNotice(s)}
          christmas={s.christmasMode}
          googleRating={googleRating}
        />
        <WhatsAppFloat />
        <CookieBanner />
      </div>
    </WhatsAppProvider>
  );
}
