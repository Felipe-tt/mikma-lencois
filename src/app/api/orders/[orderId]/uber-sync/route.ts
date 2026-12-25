import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { pollingViewer } from '@/lib/orders/pollingViewer';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit } from '@/lib/platform/rateLimit';
import { syncUberDelivery } from '@/lib/shipping/uberDeliverySync';

/**
 * POST /api/orders/[orderId]/uber-sync
 *
 * A página do pedido (cliente e painel) chama a cada ~10s enquanto a corrida
 * da Uber está em andamento: consulta a corrida e atualiza entregador,
 * posição e status, sem depender só dos webhooks. Dono do pedido ou equipe.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const viewer = await pollingViewer(req);
  if (viewer instanceof NextResponse) return viewer;
  const { uid, staff } = viewer;

  const snap = await adminDb.collection('orders').doc(orderId).get();
  if (!snap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  if (!staff && snap.data()!.userId !== uid) return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });

  // Por pedido, não por pessoa: cliente e painel abertos juntos dividem a
  // mesma cota e a Uber recebe no máximo uma consulta a cada 8s.
  if (!(await rateLimit(`uber-sync:${orderId}`, 1, 8_000))) {
    return NextResponse.json({ status: 'skipped' });
  }

  try {
    const status = await syncUberDelivery(orderId);
    return NextResponse.json({ status });
  } catch (err) {
    console.error('[uber-sync]', err);
    return NextResponse.json({ status: 'error' }, { status: 502 });
  }
}
