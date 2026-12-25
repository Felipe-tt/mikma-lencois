import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { adminDb } from '@/lib/firebase/admin';
import { cancelNfe, inutilizeNfe, issueNfe, NfeError, nfeField, syncNfe } from '@/lib/nfe/service';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';

const bodySchema = z.object({
  action: z.enum(['emit', 'sync', 'cancel', 'inutilizar']),
  environment: z.enum(['producao', 'homologacao']),
  justificativa: z.string().trim().max(255).optional(),
});

/**
 * POST /api/orders/[orderId]/nfe (equipe)
 * emit: emite (ou retoma) a nota; sync: consulta a SEFAZ; cancel: cancela;
 * inutilizar: inutiliza o número de uma nota rejeitada.
 * environment "homologacao" é a nota de teste, sem valor fiscal.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const limited = await limitPerMinute(req, 'nfe', uid, 20);
  if (limited) return limited;
  const parsed = await validateBody(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const { action, environment, justificativa } = parsed.data;

  try {
    const status =
      action === 'emit'
        ? await issueNfe(orderId, environment, { by: uid })
        : action === 'sync'
          ? await syncNfe(orderId, environment)
          : action === 'cancel'
            ? await cancelNfe(orderId, environment, justificativa ?? '')
            : await inutilizeNfe(orderId, environment);
    const nfe = (await adminDb.collection('orders').doc(orderId).get()).get(nfeField(environment)) ?? null;
    return NextResponse.json({ status, nfe });
  } catch (err) {
    if (err instanceof NfeError) return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    console.error('[nfe route]', err);
    return NextResponse.json(
      { error: 'Não foi possível falar com a SEFAZ agora. Tente de novo em instantes.' },
      { status: 502 },
    );
  }
}
