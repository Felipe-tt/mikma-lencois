import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { marcarPerdidas } from '@/lib/inventory/pecas.server';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';
import { codigosSchema } from '../schema';

const schema = z.object({ codigos: codigosSchema });

/** POST /api/painel/pecas/perdidas (equipe): o inventário não achou essas peças; saem do estoque. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-perdidas', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, schema, 16 * 1024);
  if (!parsed.ok) return parsed.response;
  try {
    return NextResponse.json(await marcarPerdidas(parsed.data.codigos, await staffName(decoded)));
  } catch (err) {
    return respostaErro(err);
  }
}
