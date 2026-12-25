import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { findPiece, piecesForVariant, piecesForOrder } from '@/lib/inventory/pieces.server';
import { pieceCodeSchema, orderIdSchema, skuSchema } from '@/lib/inventory/schema';
import { requireStaff, limitPerMinute } from '@/lib/platform/security';

/**
 * GET /api/painel/pecas (equipe)
 * ?codigo=MKP:XXXXXXXX: a peça da etiqueta lida (o leitor mostra o que é).
 * ?sku=...: as peças na loja dessa variação, para reimprimir etiquetas.
 * ?pedido=...: as peças já bipadas no pacote desse pedido.
 */
export async function GET(req: NextRequest) {
  const who = await requireStaff(req);
  if (who instanceof NextResponse) return who;
  const limited = await limitPerMinute(req, 'pecas-ler', who.uid, 240);
  if (limited) return limited;

  const params = req.nextUrl.searchParams;
  if (params.has('codigo')) {
    const code = pieceCodeSchema.safeParse(params.get('codigo'));
    if (!code.success) return NextResponse.json({ error: 'Essa etiqueta não é da loja.' }, { status: 400 });
    const peca = await findPiece(code.data);
    if (!peca) return NextResponse.json({ error: 'Etiqueta não encontrada.' }, { status: 404 });
    return NextResponse.json({ peca });
  }
  if (params.has('pedido')) {
    const orderId = orderIdSchema.safeParse(params.get('pedido'));
    if (!orderId.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    return NextResponse.json({ pecas: await piecesForOrder(orderId.data) });
  }
  const sku = skuSchema.safeParse(params.get('sku'));
  if (!sku.success) return NextResponse.json({ error: 'Informe o código ou a variação.' }, { status: 400 });
  return NextResponse.json({ pecas: await piecesForVariant(sku.data) });
}
