import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { marcarPerdidas } from '@/lib/inventory/pecas.server';
import { pecasCodigosSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';

/** POST /api/painel/pecas/perdidas (equipe): o inventário não achou essas peças; saem do estoque. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-perdidas', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, pecasCodigosSchema, 16 * 1024);
  if (!parsed.ok) return parsed.response;
  try {
    return NextResponse.json(await marcarPerdidas(parsed.data.codigos, await staffName(decoded)));
  } catch (err) {
    return respostaErro(err);
  }
}
