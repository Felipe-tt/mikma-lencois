import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { desfazerSaida } from '@/lib/inventory/pecas.server';
import { pecasCodigosSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';

/** POST /api/painel/pecas/desfazer (equipe): volta ao estoque uma saída bipada por engano (até 30 min). */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-desfazer', decoded.uid, 20);
  if (limited) return limited;
  const parsed = await validateBody(req, pecasCodigosSchema);
  if (!parsed.ok) return parsed.response;
  try {
    await desfazerSaida(parsed.data.codigos, await staffName(decoded));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return respostaErro(err);
  }
}
