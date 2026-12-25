import type { Metadata } from 'next';

import { Analytics } from '@/components/Analytics';
import { Providers } from '@/components/providers/Providers';
import { JsonLd } from '@/components/seo/JsonLd';
import { ThemeScript } from '@/components/ThemeScript';
import { TrustedTypesScript } from '@/components/TrustedTypesScript';
import { NavigationProgress } from '@/components/ui/NavigationProgress';
import { fontSans, fontDisplay } from '@/lib/content/fonts';
import { baseOpenGraph, SITE_DESCRIPTION, STORE_JSON_LD, WEBSITE_JSON_LD } from '@/lib/content/seo';

import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL ?? 'https://mikma.com.br'),
  title: { default: 'Mikma Lençóis · Lençóis direto da fábrica em Blumenau', template: '%s | Mikma Lençóis' },
  description: SITE_DESCRIPTION,
  keywords: ['lençóis', 'fronhas', 'jogos de cama', 'blumenau', 'mikma'],
  icons: {
    icon: [
      // Lua clara num círculo escuro com cantos transparentes: na aba fica
      // redondo, e no Google (que já recorta em círculo) a lua não some.
      { url: '/favicon.ico?v=3', sizes: '16x16 32x32 48x48', type: 'image/x-icon' },
      { url: '/favicon-48-google.png?v=3', sizes: '48x48', type: 'image/png' },
      { url: '/favicon-96-google.png?v=3', sizes: '96x96', type: 'image/png' },
      { url: '/favicon-192-google.png?v=3', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png?v=3', sizes: '180x180' }],
  },
  openGraph: {
    ...baseOpenGraph,
    url: '/',
    title: 'Mikma Lençóis · Lençóis direto da fábrica em Blumenau',
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Mikma Lençóis · Lençóis direto da fábrica em Blumenau',
    description: SITE_DESCRIPTION,
    images: ['/og-mikma.jpg'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="pt-BR"
      data-scroll-behavior="smooth"
      className={`${fontSans.variable} ${fontDisplay.variable}`}
      suppressHydrationWarning
    >
      <head>
        <TrustedTypesScript />
        <ThemeScript />
      </head>
      <body suppressHydrationWarning>
        <JsonLd data={WEBSITE_JSON_LD} />
        <JsonLd data={STORE_JSON_LD} />
        <Analytics />
        <NavigationProgress />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
