import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { isDocId } from '@/lib/platform/docId';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';
import { getSettings } from '@/lib/settings/settings';
import { onlyDigits } from '@/lib/shared/masks';
import { getShippingLedgerBalanceCents } from '@/lib/shipping/shippingLedger';
import { computeShippingOptions, unitWeightKg } from '@/lib/shipping/shippingPricing';

import { shippingEstimateSchema } from './schema';

interface Params {
  params: Promise<{ id: string }>;
}

// Cotações recentes por instância (10 min, até 500).
const estimateCache = new Map<string, { body: unknown; expiresAt: number }>();

// Estimativa de frete pública (sem login) pra um único produto, usada pelo
// "Calcule o frete" na página de produto, no mesmo espírito do Amazon/Mercado
// Livre, que cotam frete antes de qualquer login ou item no carrinho.
// Reaproveita a mesma computeShippingOptions do checkout: nunca duplica a
// lógica de preço de frete.
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  if (!isDocId(id)) return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
  const ip = getClientIp(req);

  if (!(await rateLimit(`shipping-estimate:${ip}`, 20, 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(`shipping-estimate:${ip}`));
  }

  try {
    const parsedBody = await validateBody(req, shippingEstimateSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { destCep, qty } = parsedBody.data;
    const cleanCep = onlyDigits(destCep);
    const quantity = qty;

    // Mesma cotação pedida de novo (outro visitante, F5) sai da memória: cada
    // CEP novo consulta ViaCEP, Nominatim, Melhor Envio, Correios, Jadlog e Uber.
    const cacheKey = `${id}:${cleanCep}:${quantity}`;
    const cached = estimateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return NextResponse.json(cached.body);

    // Teto global: um robô trocando de IP não consegue cotar sem parar e
    // queimar as APIs das transportadoras (e o Nominatim, que bane por abuso).
    if (!(await rateLimit('shipping-estimate:global', 400, 60 * 60 * 1000))) {
      return tooManyRequests(
        rateLimitRetryAfter('shipping-estimate:global'),
        'Muitas consultas de frete agora. Tente de novo em alguns minutos.',
      );
    }

    const productSnap = await adminDb.collection('products').doc(id).get();
    if (!productSnap.exists || !productSnap.data()?.active) {
      return NextResponse.json({ error: 'Produto não encontrado' }, { status: 404 });
    }
    const product = productSnap.data()!;
    const settings = await getSettings();

    const ledgerBalanceCents = await getShippingLedgerBalanceCents();
    const result = await computeShippingOptions(
      cleanCep,
      settings,
      product.price * quantity,
      unitWeightKg(product.weightKg, settings.defaultItemWeightKg) * quantity,
      ledgerBalanceCents,
    );

    const body = {
      // realPriceCents nunca vai pro cliente, só usado internamente.
      options: result.options.filter(o => o.available).map(({ realPriceCents: _realPriceCents, ...o }) => o),
      isLocal: result.isLocal,
      freeShipping: result.freeShipping,
    };
    if (estimateCache.size >= 500) estimateCache.delete(estimateCache.keys().next().value!);
    estimateCache.set(cacheKey, { body, expiresAt: Date.now() + 10 * 60_000 });
    return NextResponse.json(body);
  } catch (err) {
    console.error('shipping-estimate error:', err);
    return NextResponse.json({ error: 'Não foi possível calcular o frete agora' }, { status: 500 });
  }
}
