import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { orderStockLines } from '@/lib/inventory/orderStockLines';
import { liberarPecasDoPedido } from '@/lib/inventory/pecas.server';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { orderStockLog } from '@/lib/inventory/stockHistory';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

/**
 * POST /api/painel/pedidos/[orderId]/repor-estoque (equipe): o pedido foi
 * cancelado com o pacote já com a transportadora e o pacote voltou para a
 * loja. Devolve as peças ao estoque uma vez só (a transação confere e limpa
 * `restockPending`, então clique duplo não soma em dobro).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const who = await staffName(decoded);
  const limited = await limitPerMinute(req, 'repor-estoque', uid, 20);
  if (limited) return limited;

  const ref = adminDb.collection('orders').doc(orderId);
  const now = new Date().toISOString();
  try {
    const items = await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('NOT_FOUND');
      const order = snap.data()!;
      if (order.status !== 'cancelled' || order.restockPending !== true) throw new Error('NOTHING_PENDING');
      const lines = orderStockLines(order.items);
      const invRefs = lines.map(l => adminDb.collection('inventory').doc(l.sku));
      const invSnaps = invRefs.length ? await tx.getAll(...invRefs) : [];
      tx.update(ref, {
        restockPending: false,
        restockedAt: now,
        updatedAt: FieldValue.serverTimestamp(),
        ...timelineNoPedido(tx, ref, {
          status: 'cancelled',
          at: now,
          note: `Pacote de volta na loja: peças devolvidas ao estoque por ${who}.`,
        }),
      });
      lines.forEach((line, i) => {
        if (!invSnaps[i].exists) return;
        tx.update(invRefs[i], {
          quantity: FieldValue.increment(line.quantity),
          history: FieldValue.arrayUnion(orderStockLog(orderId, 'order_cancel', line.quantity, i, now)),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
      return order.items;
    });
    revalidarEstoqueDoPedido(items);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    if (message === 'NOTHING_PENDING') {
      return NextResponse.json({ error: 'As peças deste pedido já voltaram ao estoque.' }, { status: 409 });
    }
    throw err;
  }
  await liberarPecasDoPedido(orderId);
  return NextResponse.json({ ok: true });
}
