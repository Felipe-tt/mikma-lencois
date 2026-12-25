import { NextResponse } from 'next/server';

import { PieceError } from '@/lib/inventory/pieces.server';

/** PieceError vira a resposta com a mensagem; o resto sobe para o Sentry. */
export function pieceErrorResponse(err: unknown): NextResponse {
  if (err instanceof PieceError) {
    return NextResponse.json({ error: err.message, ...(err.code ? { code: err.code } : {}) }, { status: err.status });
  }
  throw err;
}
