import { PRODUCT_DRAFT_KEY } from '@/lib/catalog/productDraft';
import type { Size } from '@/lib/catalog/productOptions';
import type { SitePriceRule } from '@/lib/catalog/sitePrice';
import type { Product } from '@/types';

// Rolagem suave só para quem não pediu menos movimento no aparelho.
export const smoothScroll = (): ScrollBehavior =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

// Chave do campo da cor (vira id com fid): o nome do tecido tem espaços
// ("Percal 200 fios"), e id com espaço é inválido.
export const colorFieldKey = (fabric: string) => `cor-${fabric.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`;

export interface Props {
  initial?: Partial<Product> & { id?: string };
}

export function makeVariantId(size: string, fabric: string) {
  // SKU usa apenas size+fabric, cor não inclusa para evitar quebrar inventário ao trocar foto
  return `${size}_${fabric}`.toLowerCase().replace(/\s+/g, '_');
}

export interface ImgEntry {
  dataUrl: string;
  blob?: Blob;
  url?: string;
}
export interface FabricRow {
  fabric: string;
  color: string;
  colorName: string;
  qty: number;
}

export const DRAFT_KEY = PRODUCT_DRAFT_KEY;
// Até as Configurações chegarem, o campo vale como preço do site.
export const NO_SITE_MARKUP: SitePriceRule = { pct: 0, rounding: 'exato', feeCents: 0 };

export interface DraftShape {
  name: string;
  nameEditedManually: boolean;
  description: string;
  price: string;
  category: string;
  size: Size;
  fronhaCount: number;
  tags: string;
  active: boolean;
  yarnCount: string;
  composition: string;
  weightGsm: string;
  certifications: string;
  specsOpen: boolean;
  weightKg: string;
  weightEditedManually: boolean;
  weightTypedByHand: boolean;
  images: string[]; // só dataUrl, blob é reconstruído a partir daqui
  rows: FabricRow[];
  savedAt: number;
  /** Passo em que a pessoa parou (rascunhos antigos não têm). */
  step?: number;
}

export const defaultPillowcases = (size: string) => (size === 'solteiro' || size === 'berco' ? 1 : 2);

// Campos que mostram o erro de preenchimento junto deles.
export type FieldKey = 'fotos' | 'nome' | 'preco' | 'peso' | 'cor';

// Peso aceita vírgula ou ponto como decimal ("0,6" ou "0.6"), nunca milhar.
export function parseDecimal(s: string): number {
  const t = s.trim();
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head)?.[1] ?? 'image/webp';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
