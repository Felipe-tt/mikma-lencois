import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { entradaPecas } from '@/lib/inventory/pecas.server';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';
import { skuSchema } from '../schema';

const schema = z.object({
  sku: skuSchema,
  quantidade: z.number().int().min(1).max(200),
  /** true: etiquetar peças que já estão na loja (não soma no estoque). */
  existente: z.boolean(),
});

/** POST /api/painel/pecas/entrada (equipe): cria as peças e devolve os códigos para imprimir. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-entrada', decoded.uid, 20);
  if (limited) return limited;
  const parsed = await validateBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const { sku, quantidade, existente } = parsed.data;
  try {
    const pecas = await entradaPecas(sku, quantidade, existente, await staffName(decoded));
    return NextResponse.json({ pecas });
  } catch (err) {
    return respostaErro(err);
  }
}
