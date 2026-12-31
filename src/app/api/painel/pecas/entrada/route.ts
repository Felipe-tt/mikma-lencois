import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { receivePieces } from '@/lib/inventory/pieces.server';
import { pieceInboundSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { pieceErrorResponse } from '../pieceErrorResponse';

/** POST /api/painel/pecas/entrada (equipe): cria as peças e devolve os códigos para imprimir. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-entrada', decoded.uid, 20);
  if (limited) return limited;
  const parsed = await validateBody(req, pieceInboundSchema);
  if (!parsed.ok) return parsed.response;
  const { sku, quantidade, existente, lote } = parsed.data;
  try {
    const pecas = await receivePieces(sku, quantidade, existente, await staffName(decoded), lote);
    return NextResponse.json({ pecas });
  } catch (err) {
    return pieceErrorResponse(err);
  }
}
