'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { setReturnTo } from '@/lib/auth/returnTo';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/AuthContext';
import { useWishlist } from '@/lib/hooks/useWishlist';
import { ProductCard } from '@/components/product/ProductCard';
import { EmptyState } from '@/components/ui/EmptyState';
import type { Product } from '@/types';

export default function FavoritosPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { productIds, loading: wishlistLoading } = useWishlist();
  const [products, setProducts] = useState<Product[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (loading) return;
    if (!user) { setReturnTo('/favoritos'); router.replace('/entrar'); return; }
  }, [user, loading, router]);

  // Produtos já buscados ficam guardados: desfavoritar um card só tira ele
  // da grade, sem rebuscar todos e sem piscar o skeleton na página toda.
  const cacheRef = useRef(new Map<string, Product | null>());

  useEffect(() => {
    if (wishlistLoading) return;
    const cache = cacheRef.current;
    const show = () => setProducts(
      productIds.map(id => cache.get(id)).filter((p): p is Product => !!p && p.active !== false)
    );
    const missing = productIds.filter(id => !cache.has(id));
    if (missing.length === 0) { show(); setFetching(false); return; }
    let cancelled = false;
    // Um pedido só: o catálogo ativo (em cache na CDN) em vez de um por
    // produto. Favorito que não está nele saiu de linha ou foi desativado.
    fetch('/api/products')
      .then(async r => {
        if (!r.ok) return; // falha: tenta de novo na próxima mudança
        const { products: all } = await r.json() as { products: Product[] };
        const byId = new Map(all.map(p => [p.id, p]));
        for (const id of missing) cache.set(id, byId.get(id) ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled) return;
        show();
        setFetching(false);
      });
    return () => { cancelled = true; };
  }, [productIds, wishlistLoading]);

  const isLoading = loading || wishlistLoading || fetching;

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          <Link href="/conta" className="group relative mb-5 inline-flex items-center gap-1.5 text-[12px] font-medium text-mid transition-colors duration-150 before:absolute before:inset-x-0 before:-inset-y-3 before:content-[''] hover:text-ink">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="transition-transform duration-200 group-hover:-translate-x-0.5" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>
            Área do cliente
          </Link>
          <div className="flex items-end justify-between gap-4">
            <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">Favoritos</h1>
            {!isLoading && products.length > 0 && (
              <p className="tabular-nums mb-1 text-[13px] text-mid">{products.length} {products.length === 1 ? 'produto salvo' : 'produtos salvos'}</p>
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
            icon={<svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z" /></svg>}
            title="Nenhum favorito ainda"
            description="Toque no coração de um produto para guardá-lo aqui."
            actions={[{ label: 'Ver produtos', href: '/produtos' }]}
          />
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4">
            {products.map(p => <ProductCard key={p.id} product={p} />)}
          </div>
        )}
      </div>
    </div>
  );
}
