'use client';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect, useRef, useState, ViewTransition, type ReactNode } from 'react';

import { EmptySuggestions } from '@/components/cart/EmptySuggestions';
import { pedirLogin } from '@/components/layout/EntradaNoLogin';
import { ProductCard } from '@/components/product/ProductCard';
import { useAuth } from '@/components/providers/AuthContext';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconHeart } from '@/components/ui/Icon';
import { Rolling } from '@/components/ui/Rolling';
import { ProductGridSkeleton } from '@/components/ui/Skeleton';
import { SwipeToDismiss } from '@/components/ui/SwipeToDismiss';
import { Toast } from '@/components/ui/Toast';
import { setReturnTo } from '@/lib/auth/returnTo';
import { useWishlist } from '@/lib/hooks/useWishlist';
import type { Product } from '@/types';

import { FavoriteActions, type StockMap } from './FavoriteActions';

// Grade e contagem dos favoritos (a parte interativa). Voltar e título vêm
// prontos do servidor.
export function FavoritesView({ backLink, title }: { backLink: ReactNode; title: ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const { productIds, loading: wishlistLoading, failed: listFailed, retry, toggle } = useWishlist();
  const [products, setProducts] = useState<Product[]>([]);
  const [fetching, setFetching] = useState(true);
  // Sem internet não é o mesmo que sem favoritos.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Último tirado da lista, para o "Desfazer" (some sozinho).
  const [lastRemoved, setLastRemoved] = useState<Product | null>(null);
  const [undoFailed, setUndoFailed] = useState(false);
  const stock = useFavoriteStock(products);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      setReturnTo('/favoritos');
      pedirLogin(router);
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
      const removed = shownRef.current.filter(p => !next.includes(p));
      shownRef.current = next;
      if (removed.length) {
        startTransition(() => setProducts(next));
        setLastRemoved(removed.length === 1 ? removed[0] : null);
      } else setProducts(next);
    };
    const missing = productIds.filter(id => !cache.has(id));
    if (missing.length === 0) {
      show();
      setFetching(false);
      return;
    }
    // Lista que chegou depois de uma falha: espera os produtos, sem dizer que saíram da loja.
    if (!shownRef.current.length) setFetching(true);
    let cancelled = false;
    // Um pedido só: o catálogo ativo (em cache na CDN) em vez de um por
    // produto. Favorito que não está nele saiu de linha ou foi desativado.
    fetch('/api/products')
      .then(async r => {
        if (!r.ok) throw new Error(String(r.status));
        const { products: all } = (await r.json()) as { products: Product[] };
        const byId = new Map(all.map(p => [p.id, p]));
        for (const id of missing) cache.set(id, byId.get(id) ?? null);
        if (!cancelled) setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (cancelled) return;
        show();
        setFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productIds, wishlistLoading, attempt]);

  const isLoading = loading || wishlistLoading || fetching;

  return (
    <div>
      <div className="border-mist border-b bg-warm/60">
        <div className="container-shop py-6 sm:py-8">
          {backLink}
          <div className="flex items-end justify-between gap-4">
            {title}
            {!isLoading && products.length > 0 && (
              <p className="tabular-nums mb-1 text-[13px] text-mid">
                <Rolling value={products.length} /> {products.length === 1 ? 'produto salvo' : 'produtos salvos'}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="container-shop py-6 pb-20 sm:py-8">
        {undoFailed && (
          <p role="alert" className="mb-4 text-[14px] text-red-700 dark:text-red-400">
            Não deu para desfazer. Confira a internet e tente de novo.
          </p>
        )}
        {isLoading ? (
          // O mesmo esqueleto do loading.tsx: antes a espera trocava de
          // estilo (brilho para piscar) e de altura no meio do caminho.
          // Quatro colunas a partir do lg, como a grade (o padrão era o xl).
          <ProductGridSkeleton count={4} fourColsFrom="lg" />
        ) : products.length === 0 && (listFailed || (failed && productIds.length > 0)) ? (
          <EmptyState
            icon={<IconHeart size={40} strokeWidth={1.2} />}
            title="Não deu para carregar"
            description="Seus favoritos continuam guardados. Confira a internet e tente de novo."
            actions={[
              {
                label: 'Tentar de novo',
                onClick: () => {
                  setFetching(true);
                  if (listFailed) return retry();
                  setAttempt(n => n + 1);
                },
              },
            ]}
          />
        ) : products.length === 0 ? (
          <>
            <EmptyState
              icon={<IconHeart size={40} strokeWidth={1.2} />}
              title={productIds.length > 0 ? 'Seus favoritos saíram da loja' : 'Nenhum favorito ainda'}
              description={
                productIds.length > 0
                  ? 'Se voltarem à venda, aparecem aqui de novo. Enquanto isso, veja os outros produtos.'
                  : 'Toque no coração de um produto para guardar aqui e decidir com calma.'
              }
              actions={[{ label: 'Ver produtos', href: '/produtos' }]}
            />
            <EmptySuggestions />
          </>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-9 lg:grid-cols-4 imenso:grid-cols-5">
            {products.map(p => (
              <ViewTransition key={p.id} exit="fav-sai" update="fav-move" default="none">
                <div>
                  <ProductCard product={p} />
                  <FavoriteActions product={p} stock={stock} />
                </div>
              </ViewTransition>
            ))}
          </div>
        )}
      </div>
      <Toast
        open={!!lastRemoved}
        duration={6000}
        onTimeout={() => setLastRemoved(null)}
        resetKey={lastRemoved}
        from="above-mobile"
        className="fixed top-[72px] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 sm:top-auto sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        {lastRemoved && (
          <SwipeToDismiss
            onDismiss={() => setLastRemoved(null)}
            className="flex items-center gap-3 rounded-full bg-ink py-1.5 pr-1.5 pl-5 text-paper shadow-lg"
          >
            <span className="min-w-0 flex-1 truncate text-[13px]">
              <span className="font-semibold">Tirado dos favoritos</span>
              <span className="text-paper/60"> · {lastRemoved.name}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                const p = lastRemoved;
                setLastRemoved(null);
                setUndoFailed(false);
                void toggle(p.id).then(r => setUndoFailed(r === 'failed'));
              }}
              className="relative h-10 shrink-0 rounded-full bg-paper/10 px-4 text-[13px] font-semibold text-paper transition-[background-color,scale] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-[''] hover:bg-paper/20 active:scale-[0.96]"
            >
              Desfazer
            </button>
          </SwipeToDismiss>
        )}
      </Toast>
    </div>
  );
}

/**
 * Estoque das variações dos favoritos (só o número, por /api/stock), para
 * dizer embaixo de cada um se dá para comprar ou se está esgotado. Até 30
 * SKUs por consulta. Falhou: trata como sem estoque conhecido e cada
 * favorito leva à página do produto.
 */
function useFavoriteStock(products: Product[]): StockMap {
  const [stock, setStock] = useState<Record<string, number>>({});
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const skus = products.flatMap(p => p.variants.map(v => `${p.id}_${v.id}`));
  const missing = skus.filter(s => !loaded.has(s));
  const key = missing.join(',');

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const list = key.split(',');
    const chunks = Array.from({ length: Math.ceil(list.length / 30) }, (_, i) => list.slice(i * 30, i * 30 + 30));
    Promise.all(
      chunks.map(c =>
        fetch(`/api/stock?skus=${encodeURIComponent(c.join(','))}`)
          .then(r => (r.ok ? (r.json() as Promise<Record<string, number>>) : null))
          .catch(() => null),
      ),
    ).then(results => {
      if (cancelled) return;
      // Sem resposta: -1 = não sabemos (não diz "esgotado" sem saber).
      const got: Record<string, number> = {};
      results.forEach((r, i) => chunks[i].forEach(s => (got[s] = r ? (r[s] ?? 0) : -1)));
      setStock(prev => ({ ...prev, ...got }));
      setLoaded(prev => new Set([...prev, ...list]));
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return missing.length ? undefined : stock;
}
