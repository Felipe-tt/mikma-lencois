import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { avisarCliente, avisoDoStatus } from '@/lib/returns/avisarCliente';

/**
 * POST /api/painel/trocas/[returnId]/avisar (equipe): depois de aprovar,
 * recusar, receber no balcão ou concluir a troca no painel, manda o e-mail do status atual
 * para o cliente. Uma vez por status (ver avisarCliente).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ returnId: string }> }) {
  const { returnId } = await params;
  if (!isDocId(returnId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const limited = await limitPerMinute(req, 'troca-aviso', uid, 30);
  if (limited) return limited;

  const snap = await adminDb.collection('returns').doc(returnId).get();
  if (!snap.exists) return NextResponse.json({ error: 'Troca não encontrada' }, { status: 404 });
  const kind = avisoDoStatus({ status: snap.get('status'), recebidaEm: snap.get('recebidaEm') });
  if (!kind) return NextResponse.json({ result: 'nada-a-avisar' });
  const result = await avisarCliente(returnId, kind);
  return NextResponse.json({ result }, { status: result === 'erro' ? 502 : 200 });
}
