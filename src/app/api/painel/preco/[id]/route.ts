import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { productInternalPath, savedStorePrice } from '@/lib/catalog/productInternal';
import { siteRuleFrom } from '@/lib/catalog/sitePrice';
import { adminDb } from '@/lib/firebase/admin';
import { verifyAuth, limitPerMinute } from '@/lib/platform/security';

/**
 * GET /api/painel/preco/[id]: de onde vem o preço do site, só para a
 * equipe (o preço da loja física não vai no HTML da loja). Leitura apenas.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Só lê: vale na loja mesmo sem a segunda etapa do painel nesta sessão.
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'], allowWithoutSecondFactor: true });
  if (!auth.ok) return auth.response;
  const limited = await limitPerMinute(
    req,
    'preco-detalhe',
    auth.decoded.uid,
    120,
    'Muitas consultas. Aguarde um pouco.',
  );
  if (limited) return limited;
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return NextResponse.json({ error: 'Produto inválido' }, { status: 400 });

  const [prod, settings, internal] = await Promise.all([
    adminDb.collection('products').doc(id).get(),
    adminDb.collection('settings').doc('store').get(),
    adminDb.doc(productInternalPath(id)).get(),
  ]);
  if (!prod.exists) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
  const d = prod.data()!;
  const s = settings.data() ?? {};
  const rule = siteRuleFrom(s);
  return NextResponse.json(
    {
      price: Number(d.price) || 0,
      // Do interno; produto ainda não migrado tem no próprio documento.
      storePrice: savedStorePrice(d, internal.data()) ?? null,
      pct: rule.pct,
      rounding: rule.rounding,
      pixFeeCents: rule.feeCents ?? 0,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
