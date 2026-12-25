import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { advanceOrderStatus, StatusError } from '@/lib/orders/advanceStatus';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, validateBody, limitPerMinute } from '@/lib/platform/security';

import { updateStatusSchema } from './schema';

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const uid = staff.uid;

  const limited = await limitPerMinute(req, 'update-status', uid, 40);
  if (limited) return limited;

  const parsedBody = await validateBody(req, updateStatusSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  try {
    const { next, emailError } = await advanceOrderStatus(orderId, {
      fromStatus: body.fromStatus,
      trackingCode: body.trackingCode,
    });
    return NextResponse.json({ ok: true, newStatus: next, emailError });
  } catch (err) {
    if (err instanceof StatusError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
