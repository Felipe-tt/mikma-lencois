import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Rotas /api/cron/*: só o agendador, com o segredo compartilhado no
 * cabeçalho x-cron-secret (comparação em tempo constante). Devolve a
 * resposta 401 pronta, ou null para seguir.
 */
export function cronUnauthorized(req: NextRequest): NextResponse | null {
  const secret = req.headers.get('x-cron-secret');
  const expected = process.env.CRON_SECRET;
  const ok = !!secret && !!expected && secret.length === expected.length
    && timingSafeEqual(Buffer.from(secret), Buffer.from(expected));
  return ok ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
