import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { requireStaff, tooManyRequests } from '@/lib/security';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { custosRef } from '@/lib/orders/custosInternos';

export async function DELETE(req: NextRequest) {
  // Verificar autenticação
  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;

  // Rate limit: 10 chamadas por hora por usuário
  const key = `delete-cancelled:${staff.uid}`;
  if (!await rateLimit(key, 10, 60 * 60 * 1000)) return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');

  // Buscar todos os pedidos cancelados
  const snap = await adminDb
    .collection('orders')
    .where('status', '==', 'cancelled')
    .select('payment.paidAt', 'updatedAt', 'createdAt')
    .get();

  // Só limpa os que nunca foram pagos e foram cancelados há mais de 30 dias.
  // Cancelado depois de pago (estorno) é histórico financeiro e entra na
  // auditoria de estoque; antes ia embora junto.
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const docs = snap.docs.filter(d => {
    const data = d.data();
    if ((data.payment as { paidAt?: unknown } | undefined)?.paidAt) return false;
    const at = data.updatedAt?.toMillis?.() ?? Date.parse(data.updatedAt ?? data.createdAt ?? '');
    return Number.isFinite(at) && at < cutoff;
  });
  if (docs.length === 0) {
    return NextResponse.json({ deleted: 0 });
  }

  // Firestore batch suporta até 500 operações por vez (cada pedido são
  // duas: o pedido e o documento de custos).
  const BATCH_SIZE = 250;
  let deleted = 0;

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = adminDb.batch();
    docs.slice(i, i + BATCH_SIZE).forEach(d => { batch.delete(d.ref); batch.delete(custosRef(d.ref)); });
    await batch.commit();
    deleted += Math.min(BATCH_SIZE, docs.length - i);
  }

  return NextResponse.json({ deleted });
}
