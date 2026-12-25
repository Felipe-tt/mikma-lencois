'use client';
import type { ReactNode } from 'react';

import { WithPathname } from '@/components/ui/Pathname';

/**
 * Escolhe o rodapé pela rota: no checkout, só uma linha discreta (o rodapé
 * completo tira a atenção de quem está pagando). Os dois chegam prontos do
 * servidor; aqui só se lê o caminho.
 */
export function FooterByRoute({ checkout, full }: { checkout: ReactNode; full: ReactNode }) {
  return <WithPathname>{pathname => (pathname.startsWith('/checkout') ? checkout : full)}</WithPathname>;
}
