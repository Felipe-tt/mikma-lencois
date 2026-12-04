import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { withPii } from '@/lib/piiCrypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getSettings, getPauseNoticeNow } from '@/lib/settings';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { randomBytes } from 'crypto';
import { tooManyRequests, validateBody, getClientIp } from '@/lib/security';
import { normalizeAddressKey } from '@/lib/fraudSignals';
import { rollbackUnpaidOrder } from '@/lib/orders/rollbackOrder';
import { recordCardDecline } from '@/lib/orders/risk';
import { notifySeller } from '@/lib/push/notifySeller';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { computeCardTotalCents, installmentFeeRate, cardMinCents, maxInstallments } from '@/lib/orderPricing';
import { createCheckoutSchema } from './schema';
import { guardGuestPayment } from '@/lib/guestGuard';
import { loadVerifiedCart, quoteCartCoupon, chooseShipping, deliveryFields, pendingLimitResponse, reserveStockAndCreateOrder } from '@/lib/orders/placeOrder';
import { ABACATEPAY_BASE, createCardCharge, abacatePayKey, parseAbacateData } from '@/lib/abacatepayApi';
import { cardFeeFor } from '@/lib/gatewayFees';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { returnOrigin } from './returnOrigin';

// Ver nota equivalente em create-pix/route.ts.

// Timeout ou erro de rede viram uma resposta 504: os ramos de erro do POST já
// desfazem o pedido (apagam, liberam estoque e cupom). Antes a exceção caía
// no catch geral, que só respondia 500 e deixava tudo reservado.
const networkError = () => new Response(JSON.stringify({ error: 'timeout' }), { status: 504 });

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!await rateLimit(`checkout:ip:${ip}`, 20, 60 * 60 * 1000)) {
    return tooManyRequests(rateLimitRetryAfter(`checkout:ip:${ip}`));
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1], true);
    const uid = decoded.uid;

    // Convidado: precisa ter feito o registro com reCAPTCHA; limite por IP.
    const guestBlock = await guardGuestPayment(decoded, ip);
    if (guestBlock) return guestBlock;
    // Senha usada direto no Firebase, sem a checagem do site: não compra no
    // nome da conta. O pedido e a nota fiscal sairiam com o nome e o CPF da
    // pessoa, para entregar onde o invasor quisesse.
    const untrusted = await requireTrustedLogin(adminDb, decoded);
    if (untrusted) return untrusted;

    // 10/h: no cartão no site, cada cartão recusado é uma nova tentativa.
    if (!await rateLimit(`checkout:uid:${uid}`, 10, 60 * 60 * 1000)) {
      return tooManyRequests(rateLimitRetryAfter(`checkout:uid:${uid}`));
    }

    const settings = await getSettings();
    // Vendas pausadas no painel: nenhum pedido novo é criado.
    const paused = await getPauseNoticeNow();
    if (paused) return NextResponse.json({ error: paused, code: 'sales_paused' }, { status: 503 });
    const abacateSandbox = !!settings.abacatePaySandboxMode;
    const ABACATEPAY_KEY = abacatePayKey(abacateSandbox);

    const parsedBody = await validateBody(req, createCheckoutSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { address, installments, shipping, cardToken, expectedTotalCents, customer } = parsedBody.data;

    const parsedInstallments = installments;

    if (!ABACATEPAY_KEY) {
      console.error(abacateSandbox ? 'ABACATEPAY_SANDBOX_API_KEY not set' : 'ABACATEPAY_API_KEY not set');
      return NextResponse.json({ error: 'Pagamento indisponível no momento. Tente em alguns minutos.' }, { status: 500 });
    }

    const cart = await loadVerifiedCart(uid, decoded, settings);
    if (cart instanceof NextResponse) return cart;
    const { verifiedItems, productsCents } = cart;

    const coupon = await quoteCartCoupon(cart.cartCouponCode, uid, productsCents);
    const { couponDiscountCents, couponCode } = coupon;

    const shippingChoice = await chooseShipping(address.cep, shipping.carrier, settings, cart, couponDiscountCents);
    if (shippingChoice instanceof NextResponse) return shippingChoice;
    const { matchedShipping } = shippingChoice;
    const shippingCents = matchedShipping.priceCents;

    // ── Mínimo do cartão e parcelas: mesma regra do checkout (lib/orderPricing),
    // sobre o valor à vista. Antes o servidor usava R$ 100 fixo sobre os
    // produtos e ignorava o mínimo do painel; o checkout comparava com o total
    // com frete e oferecia cartão que o servidor recusava.
    const cardBaseCents = computeCardTotalCents({ productsCents, couponDiscountCents, shippingCents, feeRate: 0 });
    const minCard = cardMinCents(settings.creditMinOrderCents);
    if (cardBaseCents < minCard) {
      return NextResponse.json(
        { error: `Pagamento por cartão disponível a partir de R$ ${(minCard / 100).toFixed(2)}` },
        { status: 422 }
      );
    }
    if (parsedInstallments > maxInstallments(cardBaseCents)) {
      return NextResponse.json(
        { error: `Para este valor, o parcelamento vai até ${maxInstallments(cardBaseCents)}x.` },
        { status: 422 }
      );
    }

    // ── Aplica juros de parcelamento (se houver) ──────────────────────────────
    const feeRate = installmentFeeRate(parsedInstallments);
    const cardFee = cardFeeFor(settings, parsedInstallments);
    const totalCents = computeCardTotalCents({ productsCents, couponDiscountCents, shippingCents, feeRate, cardFee });
    // Parte do total que cobre a taxa da AbacatePay (o resto é pedido + juros).
    const cardFeeCents = totalCents - computeCardTotalCents({ productsCents, couponDiscountCents, shippingCents, feeRate });
    const installmentCents = Math.round(totalCents / parsedInstallments);

    // O token do cartão foi gerado para um valor exato: se o carrinho, o
    // frete ou o cupom mudou no meio do caminho, a página refaz o formulário.
    if (cardToken && expectedTotalCents !== totalCents) {
      return NextResponse.json(
        { error: 'O valor do pedido mudou. Confira o total e tente de novo.', code: 'AMOUNT_CHANGED', totalCents },
        { status: 409 }
      );
    }

    // ── Idempotência: evita pedido duplicado por duplo-clique/duas abas ──────
    // Ver mesmo mecanismo em create-pix/route.ts. Só reaproveita se: mesmo
    // usuário, cartão, criado há pouco, e com o MESMO valor calculado agora.
    if (!cardToken) {
      const recentCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const existingSnap = await adminDb.collection('orders')
        .where('userId', '==', uid)
        .where('status', '==', 'pending_payment')
        .where('payment.method', '==', 'card')
        .orderBy('createdAt', 'desc')
        .limit(1)
        .get();
      const existing = existingSnap.docs[0]?.data();
      if (
        existing &&
        existing.createdAt > recentCutoff &&
        existing.totalCents === totalCents &&
        existing.payment?.installments === parsedInstallments &&
        existing.payment?.checkoutUrl
      ) {
        return NextResponse.json({
          orderId: existingSnap.docs[0].id,
          checkoutUrl: existing.payment.checkoutUrl,
          totalCents: existing.totalCents,
          installments: existing.payment.installments,
          installmentCents: existing.payment.installmentCents,
        });
      }
    }

    const overLimit = await pendingLimitResponse(uid);
    if (overLimit) return overLimit;

    // Nome e e-mail vão no próprio pedido.
    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = withPii(userSnap.data());

    const orderId = `ord_${randomBytes(8).toString('hex')}`;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const now = new Date().toISOString();
    const reserveError = await reserveStockAndCreateOrder({ uid, cart, coupon, orderRef, order: {
      userId: uid,
      // Cópia do nome/e-mail: a lista de pedidos do painel lia o cadastro
      // de cada cliente, uma leitura por pedido.
      customerName: ((userData.name ?? userData.displayName ?? '') as string).slice(0, 120),
      customerEmail: ((userData.email ?? '') as string).slice(0, 200),
      items: verifiedItems,
      address,
      status: 'pending_payment',
      productsCents,
      shippingCents,
      discountCents: couponDiscountCents,
      couponDiscountCents,
      ...(couponCode ? { couponCode } : {}),
      totalCents,
      clientIp: ip,
      addressKey: normalizeAddressKey(address),
      payment: {
        method: 'card',
        installments: parsedInstallments,
        installmentCents,
        ...(cardFeeCents > 0 ? { cardFeeCents } : {}),
        abacateSandbox,
      },
      ...deliveryFields(shippingChoice),
      timeline: [
        { status: 'created', at: now, note: 'Pedido criado' },
        { status: 'payment_initiated', at: now, note: cardToken ? `Cartão no site (${parsedInstallments}x)` : `Checkout cartão iniciado (${parsedInstallments}x)` },
      ],
      createdAt: now,
      updatedAt: now,
    } });
    if (reserveError) return reserveError;

    // Avisa o vendor que alguém iniciou um pagamento (ainda não confirmado).
    // No cartão no site o resultado sai na hora: o aviso é o de pago.
    // Best-effort: nunca deve bloquear ou falhar o checkout do cliente.
    // IMPORTANTE: await de propósito, ver nota em create-pix/route.ts
    // sobre CPU throttling do Cloud Run em chamadas fire-and-forget.
    if (!cardToken) await notifySeller({
      title: 'Pagamento iniciado',
      body: `${summarizeOrderItems(verifiedItems)} · R$ ${(totalCents / 100).toFixed(2)} · ${matchedShipping.label}`,
      url: `/painel/pedidos/${orderId}`,
      data: { orderId, event: 'payment_initiated' },
    });
    if (!cardToken) await notifyInApp({
      type: 'payment_initiated',
      message: `Checkout de cartão iniciado: ${summarizeOrderItems(verifiedItems)} · R$ ${(totalCents / 100).toFixed(2)}`,
      orderId,
      url: `/painel/pedidos/${orderId}`,
    });

    if (cardToken && customer) {
      return chargeCardOnSite({
        orderId, orderRef, uid, cardToken, totalCents, installments: parsedInstallments,
        customer: { ...customer, email: ((userData.email ?? decoded.email ?? '') as string) },
        sandbox: abacateSandbox,
        rollback: async () => { await rollbackUnpaidOrder(orderId); },
      });
    }

    // ── Upsert product on AbacatePay (one per order, single-use) ─────────────
    // AbacatePay /checkouts/create precisa de um produto existente.
    // Criamos um produto temporário com externalId = orderId.
    const productRes = await fetch(`${ABACATEPAY_BASE}/products/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ABACATEPAY_KEY}`,
      },
      body: JSON.stringify({
        externalId: orderId,
        name: `Pedido #${orderId.slice(-8).toUpperCase()}`,
        description: verifiedItems.map(i => `${i.quantity}x ${i.productName}`).join(', '),
        price: totalCents,
        currency: 'BRL',
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(networkError);

    const productText = await productRes.text();
    // A resposta inteira só no erro: no sucesso ela traz o pedido descrito e
    // ia para o log a cada compra.
    if (!productRes.ok) console.error('AbacatePay product status:', productRes.status, 'body:', productText.slice(0, 1000));

    const abacateProduct = productRes.ok ? parseAbacateData<{ id?: string }>(productText) : null;
    if (!abacateProduct?.id) {
      await rollbackUnpaidOrder(orderId);
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    // ── Upsert customer on AbacatePay ─────────────────────────────────────────
    let customerId: string | undefined;
    if (userData.email && userData.cpf) {
      try {
        const custRes = await fetch(`${ABACATEPAY_BASE}/customers/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ABACATEPAY_KEY}`,
          },
          body: JSON.stringify({
            email: userData.email,
            taxId: userData.cpf,
            name: userData.displayName ?? userData.name ?? '',
            cellphone: userData.phone ?? '',
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (custRes.ok) {
          const custData = (await custRes.json()).data;
          customerId = custData?.id;
        }
      } catch {
        // customer optional, continue without it
      }
    }

    // ── Create AbacatePay checkout (hosted page) ──────────────────────────────
    // Para onde a AbacatePay manda o cliente de volta: o Origin da chamada só
    // vale se for o próprio site (ou teste local); qualquer outro vira o
    // endereço oficial, nunca um link de pagamento que volta para fora.
    const origin = returnOrigin(req.headers.get('origin'));
    const checkoutPayload: Record<string, unknown> = {
      items: [{ id: abacateProduct.id, quantity: 1 }],
      methods: ['CARD'],
      externalId: orderId,
      returnUrl: `${origin}/pedidos/${orderId}`,
      completionUrl: `${origin}/pedidos/${orderId}?pago=1`,
      // Parcelas de verdade vão em card.maxInstallments (docs v2): só no
      // metadata a página da AbacatePay ignorava a escolha do cliente. Cada
      // parcela precisa ser de pelo menos R$ 10.
      card: { maxInstallments: Math.max(1, Math.min(parsedInstallments, 12, Math.floor(totalCents / 1000))) },
      metadata: { installments: parsedInstallments },
      ...(customerId ? { customerId } : {}),
    };

    const checkRes = await fetch(`${ABACATEPAY_BASE}/checkouts/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ABACATEPAY_KEY}`,
      },
      body: JSON.stringify(checkoutPayload),
      signal: AbortSignal.timeout(15_000),
    }).catch(networkError);

    const checkText = await checkRes.text();
    // Idem: no sucesso a resposta pode trazer os dados do cliente.
    if (!checkRes.ok) console.error('AbacatePay checkout status:', checkRes.status, 'body:', checkText.slice(0, 1000));

    const checkout = checkRes.ok ? parseAbacateData<{ id?: string; url?: string }>(checkText) : null;
    if (!checkout?.id || !checkout.url) {
      Sentry.captureMessage('AbacatePay recusou create checkout', {
        level: 'error',
        tags: { route: 'create-checkout', abacatePayStatus: String(checkRes.status) },
        extra: { orderId, responseBody: checkText.slice(0, 1000) },
      });
      await rollbackUnpaidOrder(orderId);
      // Apaga o produto temporário (best-effort). Com await: no Cloud Run a
      // CPU para depois da resposta e uma chamada solta podia nem sair.
      await fetch(`${ABACATEPAY_BASE}/products/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ABACATEPAY_KEY}` },
        body: JSON.stringify({ id: abacateProduct.id }),
        signal: AbortSignal.timeout(3_000),
      }).catch(() => {});
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    await orderRef.update({
      'payment.checkoutId': checkout.id,
      'payment.checkoutUrl': checkout.url,
      'payment.abacateProductId': abacateProduct.id,
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      orderId,
      checkoutUrl: checkout.url,
      totalCents,
      installments: parsedInstallments,
      installmentCents,
    });
  } catch (err) {
    console.error('create-checkout error:', err);
    Sentry.captureException(err, { tags: { route: 'create-checkout' } });
    return NextResponse.json({ error: 'Não foi possível concluir agora. Tente de novo.' }, { status: 500 });
  }
}

// Mensagens da AbacatePay (docs: Criar cobrança Cartão) para o cliente.
function cardErrorMessage(error: string): { message: string; code: string } {
  const e = error.toLowerCase();
  if (e.includes('token')) return { code: 'TOKEN_EXPIRED', message: 'Os dados do cartão expiraram. Confira e toque em pagar de novo.' };
  if (e.includes('amount')) return { code: 'AMOUNT_CHANGED', message: 'O valor do pedido mudou. Confira o total e tente de novo.' };
  if (e.includes('card_transparents') || e.includes('not available')) {
    return { code: 'UNAVAILABLE', message: 'O pagamento com cartão no site está indisponível agora. Use a página de pagamento.' };
  }
  return { code: 'DECLINED', message: 'Não foi possível processar o pagamento com este cartão. Confira os dados ou tente outro cartão.' };
}

async function chargeCardOnSite(input: {
  orderId: string;
  orderRef: FirebaseFirestore.DocumentReference;
  uid: string;
  cardToken: string;
  totalCents: number;
  installments: number;
  customer: { name: string; email: string; taxId: string; cellphone: string };
  sandbox: boolean;
  rollback: () => Promise<void>;
}) {
  const { orderId, orderRef } = input;
  const res = await createCardCharge({
    token: input.cardToken,
    amount: input.totalCents,
    installments: input.installments,
    customer: {
      name: input.customer.name,
      email: input.customer.email,
      taxId: input.customer.taxId.replace(/\D/g, ''),
      cellphone: input.customer.cellphone.replace(/\D/g, ''),
    },
    metadata: { orderId, uid: input.uid },
    sandbox: input.sandbox,
  });

  if (!res.ok) {
    // Sem resposta (timeout/rede) ou erro do lado deles: a cobrança pode ter
    // passado. Nada de desfazer nem tentar de novo; o pedido fica aguardando
    // e o webhook (metadata.orderId) confirma se foi aprovado.
    if (res.status === 0 || res.status >= 500) {
      Sentry.captureMessage('Cartão no site sem resposta da AbacatePay', {
        level: 'warning',
        tags: { route: 'create-checkout', abacatePayStatus: String(res.status) },
        extra: { orderId, error: res.error.slice(0, 500) },
      });
      const at = new Date().toISOString();
      await orderRef.update({
        updatedAt: at,
        timeline: FieldValue.arrayUnion({ status: 'payment_processing', at, note: 'Cartão em análise: sem resposta imediata da AbacatePay' }),
      }).catch(() => {});
      return NextResponse.json({ orderId, status: 'processing' }, { status: 202 });
    }
    await input.rollback();
    const { code, message } = cardErrorMessage(res.error);
    if (res.status === 401 || res.status === 403 || code === 'UNAVAILABLE') {
      Sentry.captureMessage('AbacatePay recusou cartão no site (configuração)', {
        level: 'error',
        tags: { route: 'create-checkout', abacatePayStatus: String(res.status) },
        extra: { orderId, error: res.error.slice(0, 500) },
      });
      return NextResponse.json({ error: 'O pagamento com cartão no site está indisponível agora. Use a página de pagamento.', code: 'UNAVAILABLE' }, { status: 503 });
    }
    await recordCardDecline(input.uid);
    return NextResponse.json({ error: message, code }, { status: 402 });
  }

  const charge = res.data;
  const at = new Date().toISOString();
  // A cobrança já existe: uma falha aqui não pode virar erro 500 na tela,
  // senão o cliente tenta de novo e paga duas vezes. Confirmar o pagamento
  // e o webhook não dependem deste registro (o webhook acha o pedido pelo
  // metadata.orderId).
  await orderRef.update({
    'payment.txId': charge.id,
    ...(charge.brand ? { 'payment.cardBrand': String(charge.brand).slice(0, 20) } : {}),
    ...(charge.lastFour ? { 'payment.cardLastFour': String(charge.lastFour).slice(-4) } : {}),
    updatedAt: at,
  }).catch(err => Sentry.captureException(err, { tags: { route: 'create-checkout', step: 'save-charge' }, extra: { orderId } }));

  if (charge.status === 'APPROVED' || charge.status === 'PAID') {
    const card = charge.lastFour ? ` · final ${String(charge.lastFour).slice(-4)}` : '';
    try {
      await confirmOrderPaid(orderId, charge.id, `Cartão aprovado no site (${input.installments}x)${card}`);
    } catch (err) {
      // Cobrança aprovada: o webhook confirma de novo (idempotente).
      Sentry.captureException(err, { tags: { route: 'create-checkout', step: 'confirm-card' }, extra: { orderId } });
    }
    return NextResponse.json({ orderId, status: 'paid' });
  }

  if (charge.status === 'PENDING') {
    return NextResponse.json({ orderId, status: 'pending' });
  }

  // FAILED (ou outro estado final) já na criação: recusa.
  await input.rollback();
  await recordCardDecline(input.uid);
  return NextResponse.json({ error: cardErrorMessage('').message, code: 'DECLINED' }, { status: 402 });
}
