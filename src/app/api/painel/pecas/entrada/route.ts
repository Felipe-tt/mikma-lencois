import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { entradaPecas } from '@/lib/inventory/pecas.server';
import { pecasEntradaSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';

/** POST /api/painel/pecas/entrada (equipe): cria as peças e devolve os códigos para imprimir. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-entrada', decoded.uid, 20);
  if (limited) return limited;
  const parsed = await validateBody(req, pecasEntradaSchema);
  if (!parsed.ok) return parsed.response;
  const { sku, quantidade, existente } = parsed.data;
  try {
    const pecas = await entradaPecas(sku, quantidade, existente, await staffName(decoded));
    return NextResponse.json({ pecas });
  } catch (err) {
    return respostaErro(err);
  }
}
