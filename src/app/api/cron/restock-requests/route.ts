import { NextRequest, NextResponse } from 'next/server';
import { notifyRestockRequests } from '@/lib/restockRequests';
import { cronUnauthorized } from '@/lib/cronAuth';

// Avisa quem pediu "avise-me quando chegar" das variações que voltaram ao
// estoque. Workflow próprio, de hora em hora (restock-requests.yml).
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  const result = await notifyRestockRequests();
  return NextResponse.json({ ok: true, ...result });
}
