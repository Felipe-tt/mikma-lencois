import type { OrderStockSource } from '@/lib/inventory/stockHistory';
import { readLocal } from '@/lib/platform/safeStorage';
import { formatDate } from '@/lib/utils/format';

export interface MovementLog {
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string;
  date: string;
  by?: string;
  saleId?: string;
  source?: OrderStockSource;
}
export interface InventoryItem {
  id: string;
  productId: string;
  productName?: string;
  productImage?: string;
  productCategory?: string;
  sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
  reserved: number;
  lowStockThreshold: number;
  history?: MovementLog[];
}

// Tela principal escolhida da última vez: o estoque por tamanho (padrão) ou
// as fotos de vender e registrar chegada, como era antes.
export const VISAO_KEY = 'painel-estoque-visao';
export type Principal = 'mapa' | 'grade';
export const lerVisao = (): Principal => (readLocal(VISAO_KEY) === 'grade' ? 'grade' : 'mapa');

export function timeAgo(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 7) return `há ${d} dias`;
  return formatDate(iso);
}
