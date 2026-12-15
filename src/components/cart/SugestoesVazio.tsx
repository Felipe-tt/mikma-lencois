'use client';

import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase/db';
import { ProductCard } from '@/components/product/ProductCard';
import { ProductCardSkeleton } from '@/components/ui/Skeleton';
import { pickFeatured } from '@/lib/featuredPicks';
import { publicProduct } from '@/lib/utils/serialize';
import type { Product } from '@/types';

/**
 * Carrinho vazio: as mesmas escolhas da semana da home, para a pessoa já
 * escolher dali em vez de só ver um botão. Sem produto, não aparece nada.
 */
export function SugestoesVazio() {
  // null enquanto carrega: o espaço já fica reservado (senão o rodapé pulava).
  const [produtos, setProdutos] = useState<Product[] | null>(null);

  useEffect(() => {
    let vivo = true;
    getDocs(query(collection(db, 'products'), where('active', '==', true)))
      .then(snap => {
        if (!vivo) return;
        // Mais novos primeiro, como o catálogo da home (pickFeatured conta com isso).
        const todos = snap.docs
          .map(d => publicProduct<Product>({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
        setProdutos(pickFeatured(todos, 4));
      })
      .catch(() => { if (vivo) setProdutos([]); /* sem sugestões: o botão de ver produtos continua */ });
    return () => { vivo = false; };
  }, []);

  if (produtos?.length === 0) return null;

  return (
    <section aria-labelledby="sugestoes-vazio" className="mt-12 w-full max-w-5xl text-left">
      <h2 id="sugestoes-vazio" className="font-display mb-5 text-center text-2xl font-normal text-ink">Escolhas da semana</h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 lg:grid-cols-4">
        {produtos
          ? produtos.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 2} />)
          : Array.from({ length: 4 }, (_, i) => <ProductCardSkeleton key={i} />)}
      </div>
    </section>
  );
}
