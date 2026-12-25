import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { sendReviewReminders } from '@/lib/catalog/reviewReminders';
import { cronUnauthorized } from '@/lib/platform/cronAuth';

// Lembrete de avaliação alguns dias depois da entrega (um por pedido).
// Workflow próprio, uma vez por dia (review-reminders.yml).
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  try {
    const result = await sendReviewReminders();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    // Código do erro (ex.: FAILED_PRECONDITION = índice do Firestore ainda
    // sendo criado) no corpo, para o log do workflow dizer o motivo.
    const e = err as { code?: unknown; message?: string };
    console.error('[review-reminders] falhou', err);
    return NextResponse.json(
      { ok: false, code: String(e.code ?? ''), error: String(e.message ?? '').slice(0, 200) },
      { status: 500 },
    );
  }
}
