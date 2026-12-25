import type { Metadata } from 'next';

import { PanelGuard } from '@/components/panel/PanelGuard';
import { PanelReconnectingBanner } from '@/components/panel/PanelReconnecting';
import { PanelSidebarWrapper } from '@/components/panel/PanelSidebarWrapper';

// Sem isto o painel herdava título, descrição e prévia da home. Fora do
// índice dos buscadores, como as outras páginas privadas.
export const metadata: Metadata = {
  title: 'Painel',
  robots: { index: false, follow: false },
};

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <PanelGuard>
      <PanelReconnectingBanner />
      <PanelSidebarWrapper>{children}</PanelSidebarWrapper>
    </PanelGuard>
  );
}
