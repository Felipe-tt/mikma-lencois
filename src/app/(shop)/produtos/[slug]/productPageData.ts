import { AggregateField } from 'firebase-admin/firestore';
import { cacheLife, cacheTag } from 'next/cache';

import { toPublicReview } from '@/lib/catalog/reviews';
import { summarizeReviews, type ReviewSummary } from '@/lib/catalog/reviewSummary';
import type { PublicReview } from '@/lib/catalog/types';
import { adminDb } from '@/lib/firebase/admin';
import { isDocId } from '@/lib/platform/docId';
import { serialize, publicProduct } from '@/lib/utils/serialize';
import type { Product, InventoryItem, Review } from '@/types';

async function getProduct(id: string): Promise<Product | null> {
  const snap = await adminDb.collection('products').doc(id).get();
  if (!snap.exists || !snap.data()?.active) return null;
  return publicProduct<Product>({ id: snap.id, ...snap.data() });
}
async function getInventory(id: string): Promise<InventoryItem[]> {
  // select() reduz o payload: só campos necessários para exibir disponibilidade
  const snap = await adminDb
    .collection('inventory')
    .where('productId', '==', id)
    .select('variant', 'quantity', 'reserved', 'lowStockThreshold')
    .get();
  return snap.docs.map(d => serialize<InventoryItem>({ sku: d.id, ...d.data() }));
}
async function getRelated(product: Product): Promise<Product[]> {
  try {
    // limit(13) em vez de 12 já que filtramos o próprio produto
    const snap = await adminDb
      .collection('products')
      .where('active', '==', true)
      .where('category', '==', product.category)
      .limit(13)
      .get();
    const same = snap.docs
      .map(d => publicProduct<Product>({ id: d.id, ...d.data() }))
      .filter(p => p.id !== product.id)
      .slice(0, 12);
    if (same.length >= 4) return same;
    // Categoria com poucos produtos: completa com outros da loja pra não
    // sobrar meia linha vazia.
    const more = await adminDb.collection('products').where('active', '==', true).limit(12).get();
    const seen = new Set([product.id, ...same.map(p => p.id)]);
    const extra = more.docs.map(d => publicProduct<Product>({ id: d.id, ...d.data() })).filter(p => !seen.has(p.id));
    return [...same, ...extra].slice(0, 8);
  } catch {
    return [];
  }
}

const REVIEWS_LIMIT = 100;

async function getReviews(productId: string): Promise<{ reviews: PublicReview[]; summary: ReviewSummary }> {
  try {
    const base = adminDb.collection('reviews').where('productId', '==', productId);
    const snap = await base.orderBy('createdAt', 'desc').limit(REVIEWS_LIMIT).get();
    const reviews = snap.docs.map(d => toPublicReview(serialize<Review>({ id: d.id, ...d.data() })));
    const summary = summarizeReviews(reviews);
    // Lista cheia: total, média e distribuição contadas no banco. Antes
    // saíam só das 100 mais recentes (e o Google recebia "100 avaliações").
    if (snap.size >= REVIEWS_LIMIT) {
      try {
        const [overall, ...byRating] = await Promise.all([
          base.aggregate({ n: AggregateField.count(), media: AggregateField.average('rating') }).get(),
          ...[1, 2, 3, 4, 5].map(n => base.where('rating', '==', n).count().get()),
        ]);
        const { n, media } = overall.data();
        if (n > 0 && typeof media === 'number') {
          return {
            reviews,
            summary: {
              count: n,
              average: media,
              distribution: byRating.map(q => q.data().count) as ReviewSummary['distribution'],
            },
          };
        }
      } catch (err) {
        console.error('[produto] resumo das avaliações:', err);
      }
    }
    return { reviews, summary };
  } catch {
    return { reviews: [], summary: summarizeReviews([]) };
  }
}

// Só pra produtos "Jogos de cama" (já vêm com fronha inclusa): lista as
// Fronhas ativas do catálogo, pro cliente trocar a fronha padrão por
// outra cor/estampa na hora de comprar.
async function getPillowcaseOptions(product: Product): Promise<Product[]> {
  if (product.category !== 'Jogos de cama') return [];
  try {
    const snap = await adminDb
      .collection('products')
      .where('active', '==', true)
      .where('category', '==', 'Fronhas')
      .limit(30)
      .get();
    return snap.docs.map(d => publicProduct<Product>({ id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

// Estoque de cada Fronha candidata à troca, pra não deixar escolher uma
// que já está esgotada.
async function getPillowcaseInventory(pillowcaseIds: string[]): Promise<InventoryItem[]> {
  if (pillowcaseIds.length === 0) return [];
  try {
    const snap = await adminDb
      .collection('inventory')
      .where('productId', 'in', pillowcaseIds.slice(0, 30))
      .select('variant', 'quantity', 'reserved', 'lowStockThreshold', 'productId')
      .get();
    return snap.docs.map(d => serialize<InventoryItem>({ sku: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

/**
 * Tudo que a página do produto lê do banco, numa entrada de cache só por
 * produto ('use cache', 5 min). generateMetadata e a página usam a mesma
 * entrada. O painel limpa na hora (revalidateTag 'products' ao salvar um
 * produto, 'avaliacoes-<id>' ao moderar uma avaliação) e toda mudança de
 * estoque limpa 'produto-<id>' (lib/inventory/revalidateStock.ts).
 */
export async function getProductPage(id: string) {
  'use cache';
  cacheLife({ stale: 60, revalidate: 300, expire: 86_400 });
  cacheTag('products', `produto-${id}`, `avaliacoes-${id}`);
  if (!isDocId(id)) return null;
  const [product, inventory] = await Promise.all([getProduct(id), getInventory(id)]);
  if (!product) return null;
  const [related, { reviews, summary: reviewSummary }, pillowcaseOptions] = await Promise.all([
    getRelated(product),
    getReviews(product.id),
    getPillowcaseOptions(product),
  ]);
  // A página do Jogo de Cama mostra o estoque das fronhas para troca: a
  // venda de uma fronha também limpa esta entrada (lib/inventory/revalidateStock.ts).
  if (pillowcaseOptions.length) cacheTag(...pillowcaseOptions.map(f => `produto-${f.id}`));
  const pillowcaseInventory = await getPillowcaseInventory(pillowcaseOptions.map(f => f.id));
  return {
    product,
    inventory,
    related,
    reviews,
    reviewSummary,
    fronhaOptions: pillowcaseOptions,
    fronhaInventory: pillowcaseInventory,
  };
}
