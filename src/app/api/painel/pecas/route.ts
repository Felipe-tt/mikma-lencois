import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { buscarPeca, pecasDaVariacao, pecasDoPedido } from '@/lib/inventory/pecas.server';
import { codigoSchema, orderIdSchema, skuSchema } from '@/lib/inventory/schema';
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
    const codigo = codigoSchema.safeParse(params.get('codigo'));
    if (!codigo.success) return NextResponse.json({ error: 'Essa etiqueta não é da loja.' }, { status: 400 });
    const peca = await buscarPeca(codigo.data);
    if (!peca) return NextResponse.json({ error: 'Etiqueta não encontrada.' }, { status: 404 });
    return NextResponse.json({ peca });
  }
  if (params.has('pedido')) {
    const orderId = orderIdSchema.safeParse(params.get('pedido'));
    if (!orderId.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    return NextResponse.json({ pecas: await pecasDoPedido(orderId.data) });
  }
  const sku = skuSchema.safeParse(params.get('sku'));
  if (!sku.success) return NextResponse.json({ error: 'Informe o código ou a variação.' }, { status: 400 });
  return NextResponse.json({ pecas: await pecasDaVariacao(sku.data) });
}
