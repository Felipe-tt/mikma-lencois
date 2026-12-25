import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { conferirInventario } from '@/lib/inventory/pecas.server';
import { pecasInventarioSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';

/** POST /api/painel/pecas/inventario (equipe): compara o bipado com o sistema. Não muda nada. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-inventario', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, pecasInventarioSchema, 128 * 1024);
  if (!parsed.ok) return parsed.response;
  const { codigos, skus } = parsed.data;
  return NextResponse.json(await conferirInventario(codigos, skus?.length ? skus : null));
}
