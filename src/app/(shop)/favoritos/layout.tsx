import type { Metadata } from 'next';

// Título próprio (sem ele herdava o da home) e fora do índice dos buscadores.
export const metadata: Metadata = {
  title: 'Favoritos',
  robots: { index: false, follow: false },
};

export default function FavoritesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
