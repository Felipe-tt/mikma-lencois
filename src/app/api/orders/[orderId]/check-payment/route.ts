import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { pollingViewer } from '@/lib/orders/pollingViewer';
import { syncOrderPayment } from '@/lib/orders/syncPayment';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit } from '@/lib/platform/rateLimit';

/**
 * POST /api/orders/[orderId]/check-payment
 *
 * A página do pedido chama enquanto o PIX está na tela (e no botão "Já
 * paguei"): consulta a AbacatePay e confirma ou expira o pedido na hora,
 * sem depender só do webhook. Dono do pedido ou equipe.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const viewer = await pollingViewer(req);
  if (viewer instanceof NextResponse) return viewer;
  const { uid, staff } = viewer;

  // Polling a cada ~6s por alguns minutos cabe com folga.
  if (!(await rateLimit(`check-payment:${uid}`, 30, 60_000))) {
    return NextResponse.json({ status: 'pending' });
  }

  const snap = await adminDb.collection('orders').doc(orderId).get();
  if (!snap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  if (!staff && snap.data()!.userId !== uid) return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });

  try {
    const result = await syncOrderPayment(orderId);
    return NextResponse.json({ status: result });
  } catch (err) {
    console.error('[check-payment]', err);
    return NextResponse.json({ status: 'error' }, { status: 502 });
  }
}
