'use client';

import { useEffect, useState } from 'react';

import { WeekPicks } from '@/components/product/WeekPicks';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { pickFeatured } from '@/lib/catalog/featuredPicks';
import type { Product } from '@/types';

/**
 * Telas vazias do cliente (carrinho, favoritos, pedidos): as mesmas escolhas
 * da semana da home, buscadas no navegador. Sem produto, não aparece nada.
 */
export function EmptySuggestions() {
  // null enquanto carrega: o espaço já fica reservado (senão o rodapé pulava).
  const [products, setProducts] = useState<Product[] | null>(null);

  useEffect(() => {
    let vivo = true;
    loadCatalog()
      .then(catalog => {
        if (!vivo) return;
        // Mais novos primeiro, como o catálogo da home (pickFeatured conta com isso).
        const sorted = [...catalog].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
        setProducts(pickFeatured(sorted, 4));
      })
      .catch(() => {
        if (vivo) setProducts([]); /* sem sugestões: o botão de ver produtos continua */
      });
    return () => {
      vivo = false;
    };
  }, []);

  return <WeekPicks products={products} />;
}
