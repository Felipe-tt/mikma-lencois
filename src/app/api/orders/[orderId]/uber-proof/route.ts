import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminStorage } from '@/lib/firebase/admin';
import { pollingViewer } from '@/lib/orders/pollingViewer';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { tooManyRequests } from '@/lib/platform/security';

/**
 * GET /api/orders/[orderId]/uber-proof
 *
 * Foto da entrega Uber guardada no Storage (lib/shipping/uberProof.ts), para quem
 * comprou. A pasta é privada (storage.rules: só a equipe lê direto); aqui o
 * servidor confere que o pedido é de quem pede. A assinatura fica só com a
 * equipe, que abre pelo painel.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const viewer = await pollingViewer(req);
  if (viewer instanceof NextResponse) return viewer;
  const key = `uber-proof:${viewer.uid}`;
  if (!(await rateLimit(key, 30, 60_000))) return tooManyRequests(rateLimitRetryAfter(key));

  const order = (await getOrderSnap(orderId)).data();
  if (!order) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  if (!viewer.staff && order.userId !== viewer.uid) {
    return NextResponse.json({ error: 'Acesso negado' }, { status: 403 });
  }

  const path = order.delivery?.proof?.picture;
  if (typeof path !== 'string' || !path.startsWith(`entregas-uber/${orderId}/`)) {
    return NextResponse.json({ error: 'Sem foto da entrega' }, { status: 404 });
  }
  try {
    const file = adminStorage.bucket().file(path);
    const [[buf], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    const type = String(meta.contentType ?? '');
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': /^image\/(png|jpeg|webp)$/.test(type) ? type : 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[uber-proof]', err);
    return NextResponse.json({ error: 'Foto indisponível' }, { status: 404 });
  }
}
