import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { StatusError } from '@/lib/orders/advanceStatus';
import { markReadyForPickup } from '@/lib/orders/pickupReady';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { limitPerMinute, requireStaff } from '@/lib/platform/security';

/** Retirada na loja: a equipe avisa o cliente que o pedido está pronto. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;

  const limited = await limitPerMinute(req, 'pickup-ready', staff.uid, 40);
  if (limited) return limited;

  try {
    return NextResponse.json({ ok: true, ...(await markReadyForPickup(orderId)) });
  } catch (err) {
    if (err instanceof StatusError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
