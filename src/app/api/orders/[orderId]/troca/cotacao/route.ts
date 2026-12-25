import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireTrustedUser, validateBody, tooManyRequests } from '@/lib/platform/security';
import { devolvidosSchema, novosSchema } from '@/lib/returns/novosSchema';
import { calcularTroca } from '@/lib/returns/reenvio';
import { getSettings } from '@/lib/settings/settings';
import type { Order } from '@/types';

/**
 * POST /api/orders/[orderId]/troca/cotacao: antes de pedir a troca, o
 * cliente vê quanto paga (diferença de preço e frete do novo envio) ou
 * quanto recebe de volta.
 */
const schema = z.object({
  defeito: z.boolean().optional(),
  items: devolvidosSchema,
  novos: novosSchema,
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireTrustedUser(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  if (!(await rateLimit(`troca-cotacao:${uid}`, 30, 60 * 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`troca-cotacao:${uid}`), 'Muitas tentativas. Tente de novo mais tarde.');
  }
  const parsed = await validateBody(req, schema, 8_192);
  if (!parsed.ok) return parsed.response;
  const order = (await adminDb.collection('orders').doc(orderId).get()).data() as Order | undefined;
  if (!order || order.userId !== uid) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });

  const devolvidos = parsed.data.items.map(it => {
    const b = order.items.find(i => i.sku === it.sku);
    return { unitPrice: b?.unitPrice ?? 0, quantity: Math.min(it.quantity, b?.quantity ?? 0) };
  });
  const r = await calcularTroca(
    order,
    devolvidos,
    parsed.data.novos,
    parsed.data.defeito === true,
    await getSettings(),
  );
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  const c = r.calculo;
  return NextResponse.json({
    diferencaCents: c.diferencaCents,
    freteCents: c.freteCents,
    saldoCents: c.saldoCents,
    freteLabel: c.frete.label,
  });
}
