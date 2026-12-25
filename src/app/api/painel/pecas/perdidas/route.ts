import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { markPiecesLost } from '@/lib/inventory/pieces.server';
import { pieceCodesBodySchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { pieceErrorResponse } from '../pieceErrorResponse';

/** POST /api/painel/pecas/perdidas (equipe): o inventário não achou essas peças; saem do estoque. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-perdidas', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, pieceCodesBodySchema, 16 * 1024);
  if (!parsed.ok) return parsed.response;
  try {
    return NextResponse.json(await markPiecesLost(parsed.data.codigos, await staffName(decoded)));
  } catch (err) {
    return pieceErrorResponse(err);
  }
}
