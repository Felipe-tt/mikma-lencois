import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { nfeConfigFrom } from '@/lib/nfe/config';
import { issueNfeDevolucao, NfeError } from '@/lib/nfe/service';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';
import { getSettings } from '@/lib/settings/settings';

/**
 * POST /api/orders/[orderId]/nfe-devolucao (equipe): emite (ou continua) a
 * nota de devolução de uma troca/devolução concluída, ou do pedido inteiro
 * cancelado depois do prazo de cancelar a nota (devolucao = "cancelamento").
 * No ambiente configurado no painel, salvo se vier outro.
 */
const schema = z.object({
  devolucao: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  environment: z.enum(['producao', 'homologacao']).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const limited = await limitPerMinute(req, 'nfe-dev', uid, 10);
  if (limited) return limited;
  const parsed = await validateBody(req, schema);
  if (!parsed.ok) return parsed.response;
  const env =
    parsed.data.environment ?? nfeConfigFrom((await getSettings()) as unknown as Record<string, unknown>).environment;
  try {
    const status = await issueNfeDevolucao(orderId, parsed.data.devolucao, env, { by: uid });
    return NextResponse.json({ status, environment: env });
  } catch (err) {
    if (err instanceof NfeError) return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    console.error('[nfe-devolucao]', err);
    return NextResponse.json({ error: 'Não foi possível falar com a SEFAZ agora. Tente de novo.' }, { status: 502 });
  }
}
