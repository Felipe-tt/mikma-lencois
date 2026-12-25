import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { saidaPecas } from '@/lib/inventory/pecas.server';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';
import { codigosSchema } from '../schema';

const schema = z.object({
  codigos: codigosSchema,
  motivo: z.enum(['balcao', 'defeito', 'brinde']),
  /** true: a pessoa confirmou dar baixa em peça reservada para pedido. */
  confirmado: z.boolean().optional(),
});

/** POST /api/painel/pecas/saida (equipe): baixa no estoque das peças bipadas. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-saida', decoded.uid, 30);
  if (limited) return limited;
  const parsed = await validateBody(req, schema);
  if (!parsed.ok) return parsed.response;
  try {
    const { saleId } = await saidaPecas(
      parsed.data.codigos,
      parsed.data.motivo,
      await staffName(decoded),
      parsed.data.confirmado === true,
    );
    return NextResponse.json({ ok: true, saleId });
  } catch (err) {
    return respostaErro(err);
  }
}
