import type { Metadata } from 'next';

// Título da aba e fora do índice dos buscadores.
export const metadata: Metadata = {
  title: 'Cartões salvos',
  robots: { index: false, follow: false },
};

export default function CardsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
