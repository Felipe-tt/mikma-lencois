import 'server-only';

import { variantLabel } from '@/lib/catalog/variantLabel';
import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import type { Piece } from '@/lib/inventory/pieceCodes';

export const piecesCollection = () => adminDb.collection('pecas');
/** Pedido pago ainda na loja: dá para conferir as peças do pacote. */
export const PACKING_STATUSES = new Set(['paid', 'preparing']);
/** Valores por consulta 'in' do Firestore. */
const IN_MAX = 30;
export const inventory = (sku: string) => adminDb.collection('inventory').doc(sku);
/** Campos do estoque que o inventário usa (sem o histórico, que é grande). */
export const INVENTORY_FIELDS = ['productId', 'quantity', 'variant'];

/** Uma linha do histórico do estoque, no mesmo formato do painel. */
export function log(type: 'in' | 'out', quantity: number, reason: string, by: string, date: string, saleId: string) {
  return { type, quantity, reason, date, by, saleId };
}

export interface ProductInfo {
  nome: string;
  cores: Map<string, string>;
}

/** Nome do produto e o nome de cada cor como foi cadastrado (o estoque só guarda o código da cor). */
export async function loadProductInfo(productId: string): Promise<ProductInfo> {
  const data = productId ? (await adminDb.collection('products').doc(productId).get()).data() : undefined;
  const productName = typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : 'Produto';
  const colorNames = new Map<string, string>();
  for (const v of (data?.variants ?? []) as Array<{ id?: string; colorName?: string }>) {
    if (v.id && v.colorName) colorNames.set(v.id, v.colorName);
  }
  return { nome: productName, cores: colorNames };
}

export function pieceVariantLabel(
  variant: { id?: string; size?: string; fabric?: string; color?: string; colorName?: string } | undefined,
  info: ProductInfo,
): string {
  const v = variant ?? {};
  return variantLabel({ ...v, colorName: v.colorName ?? (v.id ? info.cores.get(v.id) : undefined) });
}

/**
 * Por variação: peças de pedidos pagos ainda na loja que não foram bipadas
 * no pacote. Estão na prateleira (com etiqueta "no estoque"), mas o número
 * do estoque já não as conta, porque saíram quando o pagamento entrou.
 */
export async function paidOnShelf(skus: string[]): Promise<Map<string, number>> {
  const wanted = new Set(skus);
  const m = new Map<string, number>();
  const orders = await adminDb
    .collection('orders')
    .where('status', 'in', [...PACKING_STATUSES])
    .select('items')
    .get();
  const openOrderIds: string[] = [];
  for (const o of orders.docs) {
    openOrderIds.push(o.id);
    for (const l of orderStockLines(o.data().items)) {
      if (wanted.has(l.sku)) m.set(l.sku, (m.get(l.sku) ?? 0) + l.quantity);
    }
  }
  // Só as peças dos pedidos abertos: a peça bipada fica com status
  // 'pedido' depois do envio, então ler todas as 'pedido' crescia com cada
  // venda da loja.
  for (let i = 0; i < openOrderIds.length; i += IN_MAX) {
    const scanned = await piecesCollection()
      .where('pedido.orderId', 'in', openOrderIds.slice(i, i + IN_MAX))
      .select('sku', 'status')
      .get();
    for (const d of scanned.docs) {
      const p = d.data() as Pick<Piece, 'sku' | 'status'>;
      if (p.status === 'pedido' && wanted.has(p.sku)) m.set(p.sku, Math.max(0, (m.get(p.sku) ?? 0) - 1));
    }
  }
  return m;
}
