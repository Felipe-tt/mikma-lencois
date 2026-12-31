import type { Product } from '@/types';

/**
 * Catálogo ativo no navegador, lido de GET /api/products (cache do servidor
 * e da CDN) em vez do Firestore. Antes cada visitante que digitava na busca
 * ou via o carrinho vazio lia todos os produtos ativos no banco: uma
 * leitura por produto, por visita. Um pedido só por página; falha não fica
 * guardada, para tentar de novo na próxima chamada.
 */
let cache: Promise<Product[]> | null = null;

export function loadCatalog(fetcher: typeof fetch = fetch): Promise<Product[]> {
  cache ??= fetcher('/api/products')
    .then(async r => {
      if (!r.ok) throw new Error(`catálogo: ${r.status}`);
      const { products } = (await r.json()) as { products?: Product[] };
      return Array.isArray(products) ? products : [];
    })
    .catch(err => {
      cache = null;
      throw err;
    });
  return cache;
}

/** Campo de busca aberto: o catálogo vem antes da primeira letra. */
export function warmCatalog(): void {
  loadCatalog().catch(() => {});
}

/** Só para os testes. */
export function resetCatalogCache(): void {
  cache = null;
}
