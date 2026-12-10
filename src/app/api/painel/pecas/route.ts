import { NextRequest, NextResponse } from 'next/server';
import { requireStaff, limitPerMinute } from '@/lib/security';
import { buscarPeca, pecasDaVariacao } from '@/lib/pecasServer';
import { codigoSchema, skuSchema } from './schema';

/**
 * GET /api/painel/pecas (equipe)
 * ?codigo=MKP:XXXXXXXX: a peça da etiqueta lida (o leitor mostra o que é).
 * ?sku=...: as peças na loja dessa variação, para reimprimir etiquetas.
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
  const sku = skuSchema.safeParse(params.get('sku'));
  if (!sku.success) return NextResponse.json({ error: 'Informe o código ou a variação.' }, { status: 400 });
  return NextResponse.json({ pecas: await pecasDaVariacao(sku.data) });
}
