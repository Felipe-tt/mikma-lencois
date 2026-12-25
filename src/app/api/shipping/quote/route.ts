import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { cartDoc } from '@/lib/cart/repository.server';
import { getProductSnap } from '@/lib/catalog/repository.server';
import { adminAuth } from '@/lib/firebase/admin';
import { cartCouponDiscountCents } from '@/lib/orders/cartCoupon';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { tooManyRequests, validateBody, getClientIp, isValidCart } from '@/lib/platform/security';
import { getSettingsNow } from '@/lib/settings/settings';
import { getShippingLedgerBalanceCents } from '@/lib/shipping/shippingLedger';
import { computeShippingOptions, unitWeightKg } from '@/lib/shipping/shippingPricing';
import { hasSecondFactor } from '@/lib/staff/staffMfa';

import { quoteSchema } from './schema';

// ── Main handler ──────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  // O carrinho mostra o frete antes do checkout (CartShipping) e cota de novo
  // quando a quantidade muda: limite próprio, para não gastar o do checkout.
  const bucket = req.nextUrl.searchParams.get('from') === 'carrinho' ? 'shipping-cart' : 'shipping';
  if (!(await rateLimit(`${bucket}:ip:${ip}`, 30, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(`${bucket}:ip:${ip}`));
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
    }
    // Token vencido ou revogado: verifyIdToken lança e o catch geral
    // respondia 500 "Erro ao calcular frete" em vez de pedir login de novo.
    const decoded = await adminAuth.verifyIdToken(authHeader.slice(7), true).catch(() => null);
    if (!decoded) {
      return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
    }
    const uid = decoded.uid;

    if (!(await rateLimit(`${bucket}:uid:${uid}`, 20, 60 * 60 * 1000))) {
      return tooManyRequests(rateLimitRetryAfter(`${bucket}:uid:${uid}`));
    }

    const parsedBody = await validateBody(req, quoteSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { destCep } = parsedBody.data;

    // Configurações lidas agora, como no pagamento: a cotação mostrada no
    // checkout é a mesma que será cobrada (o cache de 1 min é por instância).
    const [{ settings }, cartSnap] = await Promise.all([getSettingsNow(), cartDoc(uid).get()]);

    if (!cartSnap.exists || !cartSnap.data()?.items?.length) {
      return NextResponse.json({ error: 'Carrinho vazio' }, { status: 400 });
    }

    const cartItems: Array<{ productId: string; quantity: number }> = cartSnap.data()!.items;
    if (!isValidCart(cartItems)) return NextResponse.json({ error: 'Carrinho inválido' }, { status: 400 });
    const productIds = Array.from(new Set(cartItems.map(i => i.productId)));
    const productDocs = await Promise.all(productIds.map(id => getProductSnap(id)));
    const priceMap: Record<string, number> = {};
    const weightMap: Record<string, number> = {};
    for (const snap of productDocs) {
      if (snap.exists) {
        priceMap[snap.id] = snap.data()!.price as number;
        weightMap[snap.id] = unitWeightKg(snap.data()!.weightKg, settings.defaultItemWeightKg);
      }
    }

    const productValueCents = cartItems.reduce((s, i) => s + (priceMap[i.productId] ?? 0) * i.quantity, 0);
    const totalWeightKg = cartItems.reduce(
      (s, i) => s + (weightMap[i.productId] ?? unitWeightKg(undefined, settings.defaultItemWeightKg)) * i.quantity,
      0,
    );

    // Frete grátis conta os produtos menos o cupom do carrinho, igual ao
    // pagamento (senão a cotação mostrava grátis e o checkout cobrava).
    const [ledgerBalanceCents, couponCents] = await Promise.all([
      getShippingLedgerBalanceCents(),
      cartCouponDiscountCents(cartSnap.data()!.couponCode as string | undefined, productValueCents, uid),
    ]);
    const result = await computeShippingOptions(
      destCep,
      settings,
      productValueCents,
      totalWeightKg,
      ledgerBalanceCents,
      productValueCents - couponCents,
    );

    return NextResponse.json({
      // realPriceCents é informação interna (custo real de despacho) -
      // nunca deve ir pro cliente, só é usado server-side pro caixa de frete.
      options: result.options.map(({ realPriceCents: _realPriceCents, ...o }) => o),
      distKm: Math.round(result.distKm),
      isLocal: result.isLocal,
      freeShipping: result.freeShipping,
      // Diagnóstico temporário: só exposto pra seller/admin, nunca pro
      // comprador final. Motivo exato de o Uber Direct ter sido omitido
      // da lista (undefined = não se aplicava ou funcionou normalmente).
      ...(result.uberDebug && (decoded.role === 'seller' || decoded.role === 'admin') && hasSecondFactor(decoded)
        ? { uberDebug: result.uberDebug, uberSandbox: result.uberSandbox }
        : {}),
    });
  } catch (err) {
    console.error('shipping/quote error:', err);
    return NextResponse.json({ error: 'Erro ao calcular frete' }, { status: 500 });
  }
}
