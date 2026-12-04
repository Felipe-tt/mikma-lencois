import { NextRequest, NextResponse } from 'next/server';
import { requireStaff, getClientIp, validateBody } from '@/lib/security';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { updateStatusSchema } from './schema';
import { advanceOrderStatus, StatusError } from '@/lib/orders/advanceStatus';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await params;

  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const uid = staff.uid;

  const ip = getClientIp(req);
  const key = `update-status:${uid}`;
  if (!await rateLimit(key, 40, 60_000) || !await rateLimit(`update-status-ip:${ip}`, 80, 60_000)) {
    return NextResponse.json(
      { error: 'Muitas tentativas. Aguarde um pouco.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(rateLimitRetryAfter(key) / 1000)) } }
    );
  }

  const parsedBody = await validateBody(req, updateStatusSchema);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;

  try {
    const { next, emailError } = await advanceOrderStatus(orderId, { fromStatus: body.fromStatus, trackingCode: body.trackingCode });
    return NextResponse.json({ ok: true, newStatus: next, emailError });
  } catch (err) {
    if (err instanceof StatusError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
