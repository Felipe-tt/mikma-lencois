import 'server-only';

import { cacheLife, cacheTag } from 'next/cache';

import { getCatalog } from '@/lib/catalog/catalog';
import { SIZE_LABEL, FABRIC_LABEL, DEFAULT_COMPOSITION } from '@/lib/catalog/productOptions';
import { adminDb } from '@/lib/firebase/admin';

export const SITE_URL = 'https://mikma.com.br';

/**
 * Tag só do catálogo para máquinas (feed do Google, catalogo.json,
 * llms.txt). Limpa quando uma variação esgota ou volta ao estoque (ver
 * lib/inventory/revalidateStock.ts), sem mexer no cache da home e do catálogo, que
 * não mostram estoque.
 */
export const STOREFRONT_STOCK_TAG = 'vitrine-estoque';

/** Disponível (quantidade menos reservado) que conta como "em estoque". */
export function availableFromDoc(d: { get(field: string): unknown }): number {
  return ((d.get('quantity') as number) ?? 0) - ((d.get('reserved') as number) ?? 0);
}

/** Meio par de fronha (sobra da troca no solteiro) não se vende sozinho. */
export const isInStock = (available: number) => available >= 1;

interface CatalogVariant {
  sku: string;
  size: string;
  /** Chave do tamanho (casal, queen...), para cruzar com a tabela de medidas. */
  sizeKey: string;
  color: string;
  inStock: boolean;
}

interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  url: string;
  images: string[];
  priceCents: number;
  material: string;
  composition: string;
  yarnCount?: string;
  weightGsm?: number;
  /** Jogo de cama: quantas fronhas vêm (solteiro 1, os outros 2). */
  fronhaCount?: number;
  /** Peso do pacote, para o Google calcular o frete pelos Correios. */
  weightKg?: number;
  variants: CatalogVariant[];
}

/**
 * Catálogo legível por máquina (Google Merchant, assistentes de IA): o que
 * a loja mostra, com disponibilidade por variação. Nunca expõe a quantidade
 * em estoque, só se há ou não. Mesmo cache e tag do catálogo da loja, mais
 * a VITRINE_ESTOQUE_TAG para a disponibilidade.
 */
export async function getAgentCatalog(): Promise<CatalogEntry[]> {
  'use cache';
  cacheLife({ stale: 300, revalidate: 600, expire: 86_400 });
  cacheTag('products', STOREFRONT_STOCK_TAG);
  const [products, invSnap] = await Promise.all([
    getCatalog(),
    adminDb.collection('inventory').select('quantity', 'reserved').get(),
  ]);
  // Vazio é falha de leitura: vale o prazo menor, para tentar de novo logo.
  if (products.length === 0) cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  const available = new Map(invSnap.docs.map(d => [d.id, availableFromDoc(d)]));
  return products.map(p => ({
    id: p.id,
    name: p.name,
    description: (p.description ?? '').trim(),
    category: p.category,
    url: `${SITE_URL}/produtos/${p.id}`,
    images: (p.images ?? []).map(u => new URL(u, SITE_URL).href),
    priceCents: p.price,
    material: FABRIC_LABEL,
    composition: p.composition || DEFAULT_COMPOSITION,
    ...(p.yarnCount && /^\d+\/\d+$/.test(p.yarnCount) ? { yarnCount: p.yarnCount } : {}),
    ...(p.weightGsm ? { weightGsm: p.weightGsm } : {}),
    ...(p.fronhaCount ? { fronhaCount: p.fronhaCount } : {}),
    ...(p.weightKg > 0 ? { weightKg: p.weightKg } : {}),
    variants: (p.variants ?? []).map(v => {
      const sku = `${p.id}_${v.id}`;
      return {
        sku,
        size: SIZE_LABEL[v.size] ?? v.size,
        sizeKey: v.size,
        color: v.colorName || v.color,
        inStock: isInStock(available.get(sku) ?? 0),
      };
    }),
  }));
}

export function brl(cents: number): string {
  return (cents / 100).toFixed(2);
}
