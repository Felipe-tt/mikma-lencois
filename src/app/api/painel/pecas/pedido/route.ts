import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { linkPieceToOrder, unlinkPieceFromOrder } from '@/lib/inventory/pieces.server';
import { pieceOrderSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { pieceErrorResponse } from '../pieceErrorResponse';

/**
 * POST /api/painel/pecas/pedido (equipe): bipa uma peça para o pacote do
 * pedido (confere variação e quantidade) ou tira uma bipada por engano.
 */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-pedido', decoded.uid, 120);
  if (limited) return limited;
  const parsed = await validateBody(req, pieceOrderSchema);
  if (!parsed.ok) return parsed.response;
  const { orderId, codigo, acao } = parsed.data;
  try {
    if (acao === 'soltar') {
      await unlinkPieceFromOrder(orderId, codigo);
      return NextResponse.json({ ok: true });
    }
    const peca = await linkPieceToOrder(orderId, codigo, await staffName(decoded));
    return NextResponse.json({ peca });
  } catch (err) {
    return pieceErrorResponse(err);
  }
}
