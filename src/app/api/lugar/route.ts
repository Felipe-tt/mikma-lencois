import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { requestCoords } from '@/lib/platform/requestPlace';

/**
 * GET /api/lugar: onde quem pergunta está, por alto (meio grau, uns 50 km),
 * para a luz das telas de conta acompanhar o sol. Não guarda nada.
 */
export function GET(req: NextRequest) {
  return NextResponse.json(
    { lugar: requestCoords(req.headers) },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
