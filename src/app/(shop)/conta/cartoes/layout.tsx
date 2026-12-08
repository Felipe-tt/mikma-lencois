import type { Metadata } from 'next';

// A página é client component e não pode exportar metadata. Fora do índice.
export const metadata: Metadata = {
  title: 'Cartões salvos',
  robots: { index: false, follow: false },
};

export default function CartoesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
