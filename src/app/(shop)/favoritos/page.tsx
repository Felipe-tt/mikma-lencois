'use client';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect, useRef, useState, ViewTransition } from 'react';

import { ProductCard } from '@/components/product/ProductCard';
import { useAuth } from '@/components/providers/AuthContext';
import { BackLink } from '@/components/ui/BackLink';
import { EmptyState } from '@/components/ui/EmptyState';
import { Rolling } from '@/components/ui/Rolling';
import { setReturnTo } from '@/lib/auth/returnTo';
import { useWishlist } from '@/lib/hooks/useWishlist';
import type { Product } from '@/types';

import './favoritos.css';

export default function FavoritosPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { productIds, loading: wishlistLoading } = useWishlist();
  const [products, setProducts] = useState<Product[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setReturnTo('/favoritos');
      router.replace('/entrar');
      return;
    }
  }, [user, loading, router]);

  // Produtos já buscados ficam guardados: desfavoritar um card só tira ele
  // da grade, sem rebuscar todos e sem piscar o skeleton na página toda.
  const cacheRef = useRef(new Map<string, Product | null>());
  const shownRef = useRef<Product[]>([]);

  useEffect(() => {
    if (wishlistLoading) return;
    const cache = cacheRef.current;
    // Desfavoritou: o cartão sai encolhendo um pouco e os outros deslizam
    // para o lugar dele (View Transition), em vez de a grade se refazer de
    // um quadro para o outro e a pessoa perder de vista onde estava. Só na
    // remoção; a primeira carga aparece normal.
    const show = () => {
      const next = productIds.map(id => cache.get(id)).filter((p): p is Product => !!p && p.active !== false);
      const removed = shownRef.current.some(p => !next.includes(p));
      shownRef.current = next;
      if (removed) startTransition(() => setProducts(next));
      else setProducts(next);
    };
    const missing = productIds.filter(id => !cache.has(id));
    if (missing.length === 0) {
      show();
      setFetching(false);
      return;
    }
    let cancelled = false;
    // Um pedido só: o catálogo ativo (em cache na CDN) em vez de um por
    // produto. Favorito que não está nele saiu de linha ou foi desativado.
    fetch('/api/products')
      .then(async r => {
        if (!r.ok) return; // falha: tenta de novo na próxima mudança
        const { products: all } = (await r.json()) as { products: Product[] };
        const byId = new Map(all.map(p => [p.id, p]));
        for (const id of missing) cache.set(id, byId.get(id) ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled) return;
        show();
        setFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productIds, wishlistLoading]);

  const isLoading = loading || wishlistLoading || fetching;

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <BackLink href="/conta">Área do cliente</BackLink>
          <div className="flex items-end justify-between gap-4">
            <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
              Favoritos
            </h1>
            {!isLoading && products.length > 0 && (
              <p className="tabular-nums mb-1 text-[13px] text-mid">
                <Rolling value={products.length} /> {products.length === 1 ? 'produto salvo' : 'produtos salvos'}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="container-shop py-6 pb-20 sm:py-8">
        {isLoading ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="animate-pulse">
                <div className="aspect-[4/5] rounded-2xl bg-warm" />
                <div className="mt-3 h-3 w-3/4 rounded-full bg-warm" />
                <div className="mt-2 h-4 w-1/3 rounded-full bg-warm" />
              </div>
            ))}
          </div>
        ) : products.length === 0 ? (
          <EmptyState
            icon={
              <svg
                aria-hidden="true"
                width="40"
                height="40"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z" />
              </svg>
            }
            title="Nenhum favorito ainda"
            description="Toque no coração de um produto para guardá-lo aqui."
            actions={[{ label: 'Ver produtos', href: '/produtos' }]}
          />
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4">
            {products.map(p => (
              <ViewTransition key={p.id} exit="fav-sai" update="fav-move" default="none">
                <div>
                  <ProductCard product={p} />
                </div>
              </ViewTransition>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
