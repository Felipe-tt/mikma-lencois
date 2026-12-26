import { useEffect } from 'react';

import { cartProductKey, withCurrentPrices } from '@/lib/cart/cartPrices';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { readShopProducts } from '@/lib/catalog/shopProducts.client';
import type { CartItem, Product } from '@/types';

import { changeCart } from './cartHelpers';
import { cartSkus, rememberCart, stockFor } from './cartPrefetch';
import type { CartState } from './cartState';

// Carrinho ao vivo, estoque e produtos das linhas, fronhas avulsas e foco.
export function useCartLoad({
  user,
  cart,
  setStockMap,
  setActiveMap,
  productMap,
  setProductMap,
  fronhas,
  setFronhas,
  setFronhaStock,
  setPriceChanges,
  setStockReady,
  focusAfterRemoveRef,
  headingRef,
}: CartState) {
  // O estoque da última visita já foi pedido pelo layout (CartPrefetch):
  // stockFor usa essa resposta quando os SKUs são os mesmos.
  const uid = user?.uid;

  useEffect(() => {
    const items: CartItem[] = cart?.items ?? [];
    if (uid && cart) rememberCart(uid, items);
    if (!uid || items.length === 0) return;
    // Inclui a fronha trocada (Jogo de Cama): ela também precisa ter estoque.
    stockFor(uid, cartSkus(items))
      .then((map: Record<string, number>) => setStockMap(map))
      .catch(() => {})
      .finally(() => setStockReady(true));
  }, [cart, uid, setStockMap, setStockReady]);

  // Depois que o item sai da lista, o foco vai pro botão de remover da
  // linha que ocupou o lugar dele (ou da anterior, ou o título). Sem isso
  // o foco caía no <body> e o teclado voltava pro topo da página.
  useEffect(() => {
    const i = focusAfterRemoveRef.current;
    if (i === null) return;
    focusAfterRemoveRef.current = null;
    const count = cart?.items?.length ?? 0;
    const target = count === 0 ? null : Math.min(i, count - 1);
    const visible =
      target === null
        ? undefined
        : Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-remove-index="${target}"]`)).find(
            b => b.offsetParent !== null,
          );
    (visible ?? headingRef.current ?? document.getElementById('cart-empty-title'))?.focus();
  }, [cart, focusAfterRemoveRef, headingRef]);

  // Produto pode ter sido desativado (removido do catálogo) depois de já
  // estar no carrinho de alguém — sem checar isso aqui, a pessoa só
  // descobriria no checkout (ou, sem essa validação, nem descobriria:
  // era possível comprar um produto desativado que ficou esquecido no
  // carrinho). Busca em paralelo com o estoque, por productId.
  // Lido no Firestore, não no catálogo em cache: o preço daqui é gravado no
  // carrinho e precisa ser o que o servidor cobra (placeOrder lê na hora).
  // Só relê quando entra ou sai um produto (ver cartProductKey).
  const productKey = cartProductKey(cart?.items ?? []);
  useEffect(() => {
    if (!productKey) return;
    let cancelled = false;
    // Fora do catálogo ou excluído vira "indisponível" (lib/catalog/shopProducts.client).
    readShopProducts(productKey.split(','))
      .then(reads =>
        reads.map(r => ({
          ...r,
          product: r.data ? ({ id: r.id, ...r.data } as Product) : null,
        })),
      )
      .then(results => {
        if (cancelled) return;
        setActiveMap(Object.fromEntries(results.map(r => [r.id, r.active])));
        setProductMap(Object.fromEntries(results.flatMap(r => (r.product ? [[r.id, r.product]] : []))));
        // Preço mudou desde que o item entrou: o carrinho passa a mostrar (e o
        // resumo a somar) o preço que o servidor vai cobrar.
        const prices = new Map(
          results.flatMap(r => (typeof r.price === 'number' ? [[r.id, r.price] as [string, number]] : [])),
        );
        if (!user) return;
        // Aplica sobre o carrinho de agora: a busca dos preços leva tempo, e
        // gravar a lista de antes apagava item posto nesse meio-tempo.
        changeCart(user.uid, c => {
          const now = withCurrentPrices(c.items ?? [], prices);
          if (now) setPriceChanges(now.changes);
          return now ? { items: now.items } : null;
        }).catch(() => {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [productKey, user, setActiveMap, setPriceChanges, setProductMap]);

  // Jogo de cama no carrinho: o dono também troca a fronha aqui (antes só
  // dava na página do produto e no link do "Montar junto"). As fronhas vêm
  // do catálogo em cache (/api/products): antes era uma leitura no
  // Firestore por fronha ativa, a cada visita. Preço e "à venda" da troca o
  // servidor confere ao fechar o pedido (sanitizeSwaps).
  const hasBeddingSet = Object.values(productMap).some(p => p.category === 'Jogos de cama');
  useEffect(() => {
    if (!hasBeddingSet) return;
    loadCatalog()
      .then(all => setFronhas(all.filter(p => p.category === 'Fronhas')))
      .catch(() => {});
  }, [hasBeddingSet, setFronhas]);
  const pillowcaseKey = fronhas
    .flatMap(f => (f.variants ?? []).slice(0, 1).map(v => `${f.id}_${v.id}`))
    .slice(0, 30)
    .join(',');
  useEffect(() => {
    if (!pillowcaseKey) return;
    fetch(`/api/stock?skus=${encodeURIComponent(pillowcaseKey)}`)
      .then(r => (r.ok ? r.json() : {}))
      .then(setFronhaStock)
      .catch(() => {});
  }, [pillowcaseKey, cart, setFronhaStock]);

  // Item esgotado ou com quantidade acima do estoque também trava o botão:
  // antes passava daqui e o erro só aparecia no último passo do checkout.
  return { productKey, hasJogo: hasBeddingSet, fronhaKey: pillowcaseKey };
}

export type CartLoad = ReturnType<typeof useCartLoad>;
