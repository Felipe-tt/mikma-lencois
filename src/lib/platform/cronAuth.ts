import 'server-only';

import { timingSafeEqual } from 'node:crypto';

import { NextResponse, type NextRequest } from 'next/server';

/**
 * Rotas /api/cron/*: só o agendador, com o segredo compartilhado no
 * cabeçalho x-cron-secret (comparação em tempo constante). Devolve a
 * resposta 401 pronta, ou null para seguir.
 */
export function cronUnauthorized(req: NextRequest): NextResponse | null {
  const secret = Buffer.from(req.headers.get('x-cron-secret') ?? '');
  const expected = Buffer.from(process.env.CRON_SECRET ?? '');
  // Compara o tamanho em bytes: com acento no cabeçalho, o mesmo número de
  // letras dá bytes diferentes e o timingSafeEqual lançava (500, não 401).
  const ok =
    secret.length > 0 && expected.length > 0 && secret.length === expected.length && timingSafeEqual(secret, expected);
  return ok ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
