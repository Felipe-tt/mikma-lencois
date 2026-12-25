import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { nfeConfigFrom } from '@/lib/nfe/config';
import { runContabil } from '@/lib/nfe/contabilidade';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { getSettings } from '@/lib/settings/settings';

/**
 * GET /api/cron/nfe-contabilidade (uma vez por dia): no começo do mês manda
 * para a contabilidade o link das alíquotas do IBS e da CBS; nos dias 5 e
 * 10, sem resposta, lembra (lib/nfe/contabilidade.ts).
 */
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;
  const config = nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>);
  const action = await runContabil(config);
  console.log('[cron nfe-contabilidade]', action);
  return NextResponse.json({ ok: true, action });
}
