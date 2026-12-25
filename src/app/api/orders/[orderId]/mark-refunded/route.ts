import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyOrderRefunded } from '@/lib/email/cancelledEmail';
import { markOrderRefunded } from '@/lib/orders/repository.server';
import { markRefundedSchema } from '@/lib/orders/schema';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

/**
 * POST /api/orders/[orderId]/mark-refunded
 *
 * O lojista confirma que devolveu o dinheiro de um pedido pago e cancelado
 * (ou de um pagamento que chegou depois do cancelamento). O estorno em si
 * é feito fora (AbacatePay, banco); aqui só fica o registro pra auditoria
 * e o aviso some do painel.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const staff = await staffName(decoded);
  const limited = await limitPerMinute(req, 'mark-refunded', uid, 20);
  if (limited) return limited;

  const parsed = await validateBody(req, markRefundedSchema);
  if (!parsed.ok) return parsed.response;
  const note = parsed.data.note?.trim();

  const { result, refunded } = await markOrderRefunded(orderId, uid, staff, note);

  if (result === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  if (result === 'ALREADY') return NextResponse.json({ error: 'O estorno já foi registrado.' }, { status: 409 });
  if (result === 'NOTHING') {
    return NextResponse.json({ error: 'Este pedido não tem valor a estornar.' }, { status: 400 });
  }
  // Cliente fica sabendo que o dinheiro voltou (o cancelamento só dizia "será devolvido").
  if (refunded) await notifyOrderRefunded(orderId, refunded, false);
  return NextResponse.json({ ok: true });
}
