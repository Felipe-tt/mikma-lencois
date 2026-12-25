import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { ligarPecaAoPedido, soltarPecaDoPedido } from '@/lib/inventory/pecas.server';
import { requireStaff, limitPerMinute, validateBody } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

import { respostaErro } from '../erro';
import { codigoSchema, orderIdSchema } from '../schema';

const schema = z.object({
  orderId: orderIdSchema,
  codigo: codigoSchema,
  acao: z.enum(['ligar', 'soltar']),
});

/**
 * POST /api/painel/pecas/pedido (equipe): bipa uma peça para o pacote do
 * pedido (confere variação e quantidade) ou tira uma bipada por engano.
 */
export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'pecas-pedido', decoded.uid, 120);
  if (limited) return limited;
  const parsed = await validateBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const { orderId, codigo, acao } = parsed.data;
  try {
    if (acao === 'soltar') {
      await soltarPecaDoPedido(orderId, codigo);
      return NextResponse.json({ ok: true });
    }
    const peca = await ligarPecaAoPedido(orderId, codigo, await staffName(decoded));
    return NextResponse.json({ peca });
  } catch (err) {
    return respostaErro(err);
  }
}
