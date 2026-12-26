import type { Metadata } from 'next';

import { CartPrefetch } from './CartPrefetch';

// A página é client component e não pode exportar metadata: sem este
// layout ela herdava o título da home. Fora do índice dos buscadores.
export const metadata: Metadata = {
  title: 'Carrinho',
  robots: { index: false, follow: false },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CartPrefetch />
      {children}
    </>
  );
}
