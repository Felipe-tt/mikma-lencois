import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { deleteOrdersWithCosts, listCancelledOrdersForCleanup } from '@/lib/orders/repository.server';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireStaff, tooManyRequests } from '@/lib/platform/security';

export async function DELETE(req: NextRequest) {
  // Verificar autenticação
  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;

  // Rate limit: 10 chamadas por hora por usuário
  const key = `delete-cancelled:${staff.uid}`;
  if (!(await rateLimit(key, 10, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key), 'Muitas tentativas.');
  }

  // Todos os cancelados, só com os campos que o filtro usa (o pedido
  // inteiro, com itens e endereço, não precisa vir).
  const snap = await listCancelledOrdersForCleanup();

  // Só limpa os que nunca receberam dinheiro e foram cancelados há mais de
  // 30 dias. Cancelado depois de pago (estorno) é histórico financeiro e
  // entra na auditoria de estoque. Pagamento que chegou depois do
  // cancelamento não tem paidAt, só lateCaptureTxId: antes ia embora junto,
  // com o estorno ainda pendente (as regras já barram o vendedor de apagar).
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const docs = snap.docs.filter(d => {
    const data = d.data();
    const payment = data.payment as { paidAt?: unknown; lateCaptureTxId?: string; refundStatus?: string } | undefined;
    if (payment?.paidAt || payment?.lateCaptureTxId || payment?.refundStatus) return false;
    const at = data.updatedAt?.toMillis?.() ?? Date.parse(data.updatedAt ?? data.createdAt ?? '');
    return Number.isFinite(at) && at < cutoff;
  });
  if (docs.length === 0) {
    return NextResponse.json({ deleted: 0 });
  }

  // Firestore batch suporta até 500 operações por vez (cada pedido são
  // duas: o pedido e o documento de custos).
  const deleted = await deleteOrdersWithCosts(docs);

  return NextResponse.json({ deleted });
}
