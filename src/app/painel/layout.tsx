import type { Metadata } from 'next';
import { PainelGuard } from '@/components/painel/PainelGuard';
import { PainelSidebarWrapper } from '@/components/painel/PainelSidebarWrapper';
import { PainelReconnectingBanner } from '@/components/painel/PainelReconnecting';

// Sem isto o painel herdava título, descrição e prévia da home. Fora do
// índice dos buscadores, como as outras páginas privadas.
export const metadata: Metadata = {
  title: 'Painel',
  robots: { index: false, follow: false },
};

export default function PainelLayout({ children }: { children: React.ReactNode }) {
  return (
    <PainelGuard>
      <PainelReconnectingBanner />
      <PainelSidebarWrapper>
        {children}
      </PainelSidebarWrapper>
    </PainelGuard>
  );
}
