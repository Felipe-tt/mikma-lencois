import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { liberarPecasDoPedido } from '@/lib/inventory/pecas.server';
import { restockReturnedPackage } from '@/lib/inventory/repository.server';
import { revalidarEstoqueDoPedido } from '@/lib/inventory/revalidarEstoque';
import { invalidDocId, isDocId } from '@/lib/platform/docId';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { staffName } from '@/lib/staff/staffName';

/**
 * POST /api/painel/pedidos/[orderId]/repor-estoque (equipe): o pedido foi
 * cancelado com o pacote já com a transportadora e o pacote voltou para a
 * loja. Devolve as peças ao estoque uma vez só (a transação confere e limpa
 * `restockPending`, então clique duplo não soma em dobro).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  if (!isDocId(orderId)) return invalidDocId();
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const uid = decoded.uid;
  const who = await staffName(decoded);
  const limited = await limitPerMinute(req, 'repor-estoque', uid, 20);
  if (limited) return limited;

  const now = new Date().toISOString();
  try {
    const items = await restockReturnedPackage(orderId, who, now);
    revalidarEstoqueDoPedido(items);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message === 'NOT_FOUND') return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });
    if (message === 'NOTHING_PENDING') {
      return NextResponse.json({ error: 'As peças deste pedido já voltaram ao estoque.' }, { status: 409 });
    }
    throw err;
  }
  await liberarPecasDoPedido(orderId);
  return NextResponse.json({ ok: true });
}
