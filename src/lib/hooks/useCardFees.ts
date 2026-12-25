'use client';

import { useEffect, useState } from 'react';

import { publicCardFees, type PublicCardFees } from '@/lib/gatewayFees';

// Uma busca só por página, dividida por todos os cartões de produto.
let cached: PublicCardFees | null = null;
let pending: Promise<PublicCardFees | null> | null = null;

function load(): Promise<PublicCardFees | null> {
  pending ??= fetch('/api/checkout/pix-discount')
    .then(r => (r.ok ? r.json() : null))
    .then(d => (cached = d?.cardFees ? publicCardFees(d.cardFees) : null))
    .catch(() => null)
    .finally(() => {
      if (!cached) pending = null;
    });
  return pending;
}

/**
 * Taxas do cartão do painel, para mostrar a parcela igual ao checkout.
 * null enquanto carrega: sem a taxa certa, é melhor não mostrar parcela.
 */
export function useCardFees(): PublicCardFees | null {
  const [fees, setFees] = useState<PublicCardFees | null>(cached);
  useEffect(() => {
    if (cached) return;
    let alive = true;
    void load().then(f => {
      if (alive && f) setFees(f);
    });
    return () => {
      alive = false;
    };
  }, []);
  return fees;
}
