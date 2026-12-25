import { NextResponse } from 'next/server';

import { PecaErro } from '@/lib/inventory/pecas.server';

/** PecaErro vira a resposta com a mensagem; o resto sobe para o Sentry. */
export function respostaErro(err: unknown): NextResponse {
  if (err instanceof PecaErro) {
    return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
  }
  throw err;
}
