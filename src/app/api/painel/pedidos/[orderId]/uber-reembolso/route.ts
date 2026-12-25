import { FieldValue } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { CONTACT_EMAIL } from '@/lib/email/layout';
import { adminDb } from '@/lib/firebase/admin';
import { comCustosInternos, custosRef } from '@/lib/orders/custosInternos';
import type { CustosInternos } from '@/lib/orders/types';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import {
  UBER_REFUND_REASONS,
  type UberRefundReason,
  uberErrorMessage,
  uberSubmitRefund,
} from '@/lib/shipping/uberDirect';
import { staffName } from '@/lib/staff/staffName';
import type { Order } from '@/types';

const schema = z.object({
  reason: z.enum(Object.keys(UBER_REFUND_REASONS) as [UberRefundReason, ...UberRefundReason[]]),
  amountCents: z.number().int().min(1).max(10_000_000),
  notes: z.string().trim().max(1000).optional(),
  items: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  /** Corrida a que o pedido se refere: a atual, ou a devolvida (ida da volta). */
  deliveryId: z
    .string()
    .regex(/^del_[\w-]{4,80}$/)
    .optional(),
});

/**
 * POST /api/painel/pedidos/[orderId]/uber-reembolso (equipe)
 * Pede à Uber o reembolso de uma corrida do pedido (item danificado, não
 * entregue, volta que não chegou...). A Uber só aceita pela API com acordo
 * fechado com ela; sem isso responde 403 e a equipe pede pelo painel da Uber.
 * Cada pedido fica registrado nos custos do pedido, com quem pediu e o resultado.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'uber-reembolso', decoded.uid, 5);
  if (limited) return limited;
  const parsed = await validateBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;

  const ref = adminDb.collection('orders').doc(orderId);
  const custos = custosRef(ref);
  const [orderSnap, custosSnap] = await Promise.all([ref.get(), custos.get()]);
  const order = orderSnap.data();
  if (!order) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
  // Corridas canceladas e pedidos de reembolso ficam no documento de custos
  // (pedido antigo: no próprio pedido).
  const d = comCustosInternos(
    order.delivery as Order['delivery'] | undefined,
    custosSnap.data() as CustosInternos | undefined,
  );
  // Só corridas deste pedido: a atual, a que foi devolvida ou uma cancelada.
  const canceled = (d.uberCanceledRides ?? []).map(r => r?.id);
  const allowed = [d.uberDirectDeliveryId, d.uberReturn?.fromDeliveryId, ...canceled].filter(
    (x): x is string => typeof x === 'string',
  );
  const deliveryId = body.deliveryId ?? allowed[0];
  if (!deliveryId || !allowed.includes(deliveryId)) {
    return NextResponse.json({ error: 'Este pedido não tem corrida da Uber para pedir reembolso.' }, { status: 400 });
  }
  // Um erro de digitação (189000 no lugar de 18900) ia para a Uber como está.
  const totalCents = Number(order.totalCents) || 0;
  if (totalCents > 0 && body.amountCents > totalCents) {
    return NextResponse.json({ error: 'O valor passa do total do pedido.' }, { status: 400 });
  }
  if ((d.uberRefundRequests ?? []).some(r => r.deliveryId === deliveryId && r.reason === body.reason && r.ok)) {
    return NextResponse.json(
      { error: 'Já existe um pedido de reembolso com esse motivo para esta corrida.' },
      { status: 409 },
    );
  }

  const by = await staffName(decoded);
  let ok = true;
  let message = 'Pedido enviado à Uber. A resposta chega por e-mail e, se aprovado, pelo aviso de reembolso.';
  try {
    await uberSubmitRefund(
      {
        deliveryId,
        reason: body.reason,
        amountCents: body.amountCents,
        requesterEmail: CONTACT_EMAIL,
        notes: [`Pedido ${orderId.slice(-8).toUpperCase()}`, body.notes].filter(Boolean).join('. '),
        items: body.items,
      },
      !!d.uberSandbox,
    );
  } catch (err) {
    ok = false;
    const status = (err instanceof Error ? err.message : '').match(/refund falhou: (\d{3})/)?.[1];
    message =
      status === '403'
        ? 'A Uber não liberou pedidos de reembolso pela API nesta conta (precisa de acordo com a Uber). Peça pelo painel da Uber Direct.'
        : status === '409'
          ? 'A Uber já tem um pedido de reembolso para esta corrida.'
          : `A Uber recusou o pedido: ${uberErrorMessage(err)}.`;
    console.error('[uber-reembolso]', err);
  }

  await custos.set(
    {
      uberRefundRequests: FieldValue.arrayUnion({
        deliveryId,
        reason: body.reason,
        amountCents: body.amountCents,
        at: new Date().toISOString(),
        by,
        ok,
        message,
      }),
    },
    { merge: true },
  );
  return NextResponse.json({ ok, message }, { status: ok ? 200 : 502 });
}
