import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { cameThroughEdge } from '@/lib/platform/ip';
import { requireAdmin, getClientIp } from '@/lib/platform/security';

/**
 * GET /api/painel/ip-check (só admin)
 *
 * Diagnóstico: mostra de onde o site está tirando o IP do visitante em
 * produção (App Hosting, Cloudflare). Serve pra conferir que os limites por
 * IP usam o IP real e não um header que o visitante poderia forjar.
 */
export async function GET(req: NextRequest) {
  const who = await requireAdmin(req);
  if (who instanceof NextResponse) return who;
  const h = req.headers;
  return NextResponse.json(
    {
      usado: getClientIp(req),
      viaCloudflare: cameThroughEdge(h),
      'x-fah-client-ip': h.get('x-fah-client-ip'),
      'cf-connecting-ip': h.get('cf-connecting-ip'),
      'x-forwarded-for': h.get('x-forwarded-for'),
      'fastly-client-ip': h.get('fastly-client-ip'),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
