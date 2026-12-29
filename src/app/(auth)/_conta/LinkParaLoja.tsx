'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';

import { sairCom } from '@/lib/auth/saida.client';

/** Link que sai das telas de conta: o vento leva o lençol e a loja aparece por baixo. */
export function LinkParaLoja({
  href,
  ida = false,
  ...resto
}: Omit<ComponentProps<typeof Link>, 'href' | 'onClick'> & { href: string; ida?: boolean }) {
  const router = useRouter();
  return (
    <Link
      {...resto}
      href={href}
      onClick={e => {
        // Abrir em outra aba continua funcionando.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void sairCom(() => router.push(href), ida);
      }}
    />
  );
}
