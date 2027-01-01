import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { dispatchPieces } from '@/lib/inventory/pieces.server';
import { pieceDispatchSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { pieceErrorResponse } from '../pieceErrorResponse';

/** POST /api/painel/pecas/saida (equipe): baixa no estoque das peças bipadas. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-saida', decoded.uid, 30);
  if (limited) return limited;
  const parsed = await validateBody(req, pieceDispatchSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const { saleId } = await dispatchPieces(
      parsed.data.codigos,
      parsed.data.motivo,
      await staffName(decoded),
      parsed.data.confirmado === true,
      parsed.data.lote,
    );
    return NextResponse.json({ ok: true, saleId });
  } catch (err) {
    return pieceErrorResponse(err);
  }
}
