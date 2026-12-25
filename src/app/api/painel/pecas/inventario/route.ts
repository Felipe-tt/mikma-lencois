import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { checkInventory } from '@/lib/inventory/pieces.server';
import { pieceInventorySchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';

/** POST /api/painel/pecas/inventario (equipe): compara o bipado com o sistema. Não muda nada. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-inventario', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, pieceInventorySchema, 128 * 1024);
  if (!parsed.ok) return parsed.response;
  const { codigos, skus } = parsed.data;
  return NextResponse.json(await checkInventory(codigos, skus?.length ? skus : null));
}
