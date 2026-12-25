import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { correctTrackingCode } from '@/lib/orders/repository.server';
import { trackingCodeSchema } from '@/lib/orders/schema';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { normalizeTrackingCode } from '@/lib/shipping/carriers';

/**
 * POST /api/orders/[orderId]/tracking-code
 *
 * Corrige o código de rastreio de um pedido já despachado (Correios/Jadlog).
 * Antes o único jeito era "Cancelar entrega" e despachar de novo, o que
 * mandava um segundo e-mail de "pedido enviado" pro cliente.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const limited = await limitPerMinute(req, 'tracking-code', uid, 20);
  if (limited) return limited;

  const parsed = await validateBody(req, trackingCodeSchema);
  if (!parsed.ok) return parsed.response;
  const code = normalizeTrackingCode(parsed.data.trackingCode);

  const result = await correctTrackingCode(orderId, code);

  if (result === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  if (result === 'NOT_SHIPPED') {
    return NextResponse.json({ error: 'Só dá pra corrigir o código de um pedido já enviado.' }, { status: 409 });
  }
  if (result === 'NOT_MANUAL') {
    return NextResponse.json({ error: 'Esta entrega não usa código de rastreio.' }, { status: 400 });
  }
  if (result === 'INVALID') {
    return NextResponse.json({ error: 'Código de rastreio inválido para esta transportadora.' }, { status: 400 });
  }
  return NextResponse.json({ ok: true, trackingCode: code });
}
