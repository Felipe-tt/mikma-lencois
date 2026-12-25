import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { nfeActionSchema } from '@/lib/nfe/schema';
import { cancelNfe, voidNfeNumber, issueNfe, NfeError, nfeField, syncNfe } from '@/lib/nfe/service';
import { getOrderSnap } from '@/lib/orders/repository.server';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { validateBody, requireStaff, limitPerMinute } from '@/lib/platform/security';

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
  const parsed = await validateBody(req, nfeActionSchema);
  if (!parsed.ok) return parsed.response;
  const { action, environment, justificativa } = parsed.data;

  try {
    let status;
    if (action === 'emit') status = await issueNfe(orderId, environment, { by: uid });
    else if (action === 'sync') status = await syncNfe(orderId, environment);
    else if (action === 'cancel') status = await cancelNfe(orderId, environment, justificativa ?? '');
    else status = await voidNfeNumber(orderId, environment);
    const nfe = (await getOrderSnap(orderId)).get(nfeField(environment)) ?? null;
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
