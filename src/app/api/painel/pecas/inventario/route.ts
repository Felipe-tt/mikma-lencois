import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { conferirInventario } from '@/lib/inventory/pecas.server';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';

import { codigoSchema, skuSchema } from '../schema';

const schema = z.object({
  /** Tudo o que foi bipado na prateleira (a loja inteira cabe com folga). */
  codigos: z
    .array(codigoSchema)
    .max(5000)
    .transform(lista => [...new Set(lista)]),
  /** Só essas variações; vazio ou ausente confere a loja toda. */
  skus: z.array(skuSchema).max(300).optional(),
});

/** POST /api/painel/pecas/inventario (equipe): compara o bipado com o sistema. Não muda nada. */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-inventario', decoded.uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, schema, 128 * 1024);
  if (!parsed.ok) return parsed.response;
  const { codigos, skus } = parsed.data;
  return NextResponse.json(await conferirInventario(codigos, skus?.length ? skus : null));
}
