import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/security';
import { staffName } from '@/lib/staffName';
import { marcarPerdidas } from '@/lib/pecasServer';
import { codigosSchema } from '../schema';
import { respostaErro } from '../erro';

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
