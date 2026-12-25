import { randomBytes } from 'crypto';

import * as Sentry from '@sentry/nextjs';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isGuestToken } from '@/lib/auth/guestAccess';
import { adminDb } from '@/lib/firebase/admin';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { openPayment, orderCustomer } from '@/lib/orders/openPayment';
import { pagadorDoCadastro, type Pagador } from '@/lib/orders/pagador';
import {
  quoteOrder,
  recentPendingOrder,
  deliveryFields,
  custosDoFrete,
  pendingLimitResponse,
  reserveStockAndCreateOrder,
} from '@/lib/orders/placeOrder';
import { maxReservedUnits } from '@/lib/orders/reservedUnits';
import { recordCardDecline } from '@/lib/orders/risk';
import { rollbackUnpaidOrder } from '@/lib/orders/rollbackOrder';
import { isSameOrderRequest } from '@/lib/orders/sameOrder';
import { ABACATEPAY_BASE, createCardCharge, parseAbacateData } from '@/lib/payments/abacatepayApi';
import { normalizeAddressKey } from '@/lib/payments/fraudSignals';
import {
  computeCardTotalCents,
  cardInstallmentTotalCents,
  cardMinCents,
  maxInstallments,
} from '@/lib/payments/orderPricing';
import { notifyCardSaved } from '@/lib/payments/savedCardAlert';
import {
  cardAddressKey,
  cardEnv,
  deleteSavedCard,
  lockSavedCard,
  saveCardFromCharge,
  savedCardToken,
  touchSavedCard,
  unlockSavedCard,
  type CardEnv,
} from '@/lib/payments/savedCards';
import { requestPlace } from '@/lib/platform/requestPlace';
import { validateBody, getClientIp } from '@/lib/platform/security';
import { providerErrorBody } from '@/lib/platform/sentryPrivacy';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { formatCurrency } from '@/lib/utils/format';

import { pagadorDaConta } from './cpfDaConta';
import { returnOrigin } from './returnOrigin';
import { createCheckoutSchema } from './schema';

// Ver nota equivalente em create-pix/route.ts.

// Timeout ou erro de rede viram uma resposta 504: os ramos de erro do POST já
// desfazem o pedido (apagam, liberam estoque e cupom). Antes a exceção caía
// no catch geral, que só respondia 500 e deixava tudo reservado.
const networkError = () => new Response(JSON.stringify({ error: 'timeout' }), { status: 504 });

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  // Cartão salvo travado por esta chamada: solta se algo der errado antes de cobrar.
  let lockedCard: string | null = null;

  try {
    // 10/h por conta: no cartão no site, cada cartão recusado é uma nova tentativa.
    const caller = await openPayment(req, ip, { name: 'checkout', perIpPerHour: 20, perUserPerHour: 10 });
    if (caller instanceof NextResponse) return caller;
    const { decoded, uid, settings, abacateSandbox, abacateKey: ABACATEPAY_KEY } = caller;

    const parsedBody = await validateBody(req, createCheckoutSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const {
      address,
      installments: parsedInstallments,
      shipping,
      cardToken,
      savedCardId,
      expectedTotalCents,
      customer,
    } = parsedBody.data;
    // Cartão salvo é coisa de conta: convidado não salva nem usa.
    const guest = isGuestToken(decoded);
    const saveCard = !!parsedBody.data.saveCard && !guest;
    const onSite = !!cardToken || !!savedCardId;
    const env = cardEnv(abacateSandbox);
    const addressKey = cardAddressKey(address);
    // O cardToken do cartão salvo: só se for desta conta e deste ambiente.
    const saved = savedCardId && !guest ? await savedCardToken(adminDb, uid, env, savedCardId, addressKey) : null;
    if (savedCardId && !saved) {
      return NextResponse.json(
        { error: 'Esse cartão não está mais salvo na sua conta. Escolha outro.', code: 'SAVED_CARD_GONE' },
        { status: 404 },
      );
    }
    // Um toque só para onde o cartão já pagou. Endereço novo: o cliente
    // digita o cartão uma vez (o banco confirma no 3DS) e o endereço fica
    // liberado. Quem roubar a sessão não manda compra para outro lugar.
    if (saved && !saved.addressKnown) {
      return NextResponse.json(
        {
          error:
            'Endereço novo: por segurança, digite o cartão uma vez para entregar aqui. Depois o cartão salvo fica liberado para este endereço.',
          code: 'SAVED_CARD_NEW_ADDRESS',
        },
        { status: 409 },
      );
    }

    const quote = await quoteOrder(uid, decoded, settings, address.cep, shipping.carrier);
    if (quote instanceof NextResponse) return quote;
    const { cart, coupon, shippingChoice } = quote;
    const { verifiedItems, productsCents } = cart;
    const { couponDiscountCents, couponCode } = coupon;
    const { matchedShipping } = shippingChoice;
    const shippingCents = matchedShipping.priceCents;

    // ── Mínimo do cartão e parcelas: mesma regra do checkout (lib/payments/orderPricing),
    // sobre o valor à vista. Antes o servidor usava R$ 100 fixo sobre os
    // produtos e ignorava o mínimo do painel; o checkout comparava com o total
    // com frete e oferecia cartão que o servidor recusava.
    const cardBaseCents = computeCardTotalCents({ productsCents, couponDiscountCents, shippingCents });
    const minCard = cardMinCents(settings.creditMinOrderCents);
    if (cardBaseCents < minCard) {
      return NextResponse.json(
        { error: `Pagamento por cartão disponível a partir de ${formatCurrency(minCard)}` },
        { status: 422 },
      );
    }
    if (parsedInstallments > maxInstallments(cardBaseCents)) {
      return NextResponse.json(
        { error: `Para este valor, o parcelamento vai até ${maxInstallments(cardBaseCents)}x.` },
        { status: 422 },
      );
    }

    // ── Total no cartão: sem juros até 3x, taxa da parcela depois ─────────────
    const totalCents = cardInstallmentTotalCents(
      { productsCents, couponDiscountCents, shippingCents },
      parsedInstallments,
      settings,
    );
    // Parte do total acima do pedido (taxa da AbacatePay e, de 4x, juros).
    const cardFeeCents = totalCents - cardBaseCents;
    const installmentCents = Math.round(totalCents / parsedInstallments);

    // O token do cartão foi gerado para um valor exato: se o carrinho, o
    // frete ou o cupom mudou no meio do caminho, a página refaz o formulário.
    if (onSite && expectedTotalCents !== totalCents) {
      return NextResponse.json(
        { error: 'O valor do pedido mudou. Confira o total e tente de novo.', code: 'AMOUNT_CHANGED', totalCents },
        { status: 409 },
      );
    }

    // ── Idempotência: evita pedido duplicado por duplo-clique/duas abas ──────
    // Ver mesmo mecanismo em create-pix/route.ts. Só reaproveita se: mesmo
    // usuário, cartão, criado há pouco, e com o MESMO valor calculado agora.
    if (!onSite) {
      const recent = await recentPendingOrder(uid, 'card');
      const existing = recent?.data;
      if (
        recent &&
        existing &&
        isSameOrderRequest(existing, {
          items: verifiedItems,
          address,
          carrier: matchedShipping.carrier,
          couponCode,
          totalCents,
        }) &&
        existing.payment?.installments === parsedInstallments &&
        existing.payment?.checkoutUrl
      ) {
        return NextResponse.json({
          orderId: recent.id,
          checkoutUrl: existing.payment.checkoutUrl,
          totalCents: existing.totalCents,
          installments: existing.payment.installments,
          installmentCents: existing.payment.installmentCents,
        });
      }
    }

    const overLimit = await pendingLimitResponse(uid);
    if (overLimit) return overLimit;

    const { userData, customerName, customerEmail } = await orderCustomer(uid);
    // Cartão no site: nome, CPF e celular da cobrança são os do cadastro
    // (ver pagadorDaConta); o corpo só confere o CPF do token.
    const payer = onSite && customer ? pagadorDaConta(userData, customer.taxId, decoded.email) : null;
    if (payer && !payer.ok) {
      return NextResponse.json({ error: payer.error, code: payer.code }, { status: payer.status });
    }

    // Uma cobrança por vez no cartão salvo: com o cardToken não há código
    // de uso único, e clique duplo ou duas abas cobrariam duas vezes.
    if (saved) {
      if (!(await lockSavedCard(adminDb, savedCardId!))) {
        return NextResponse.json(
          {
            error: 'Já tem um pagamento com este cartão em andamento. Confira em Meus pedidos antes de tentar de novo.',
            code: 'PAYMENT_IN_PROGRESS',
          },
          { status: 409 },
        );
      }
      lockedCard = savedCardId!;
    }

    const orderId = `ord_${randomBytes(8).toString('hex')}`;
    const orderRef = adminDb.collection('orders').doc(orderId);
    const now = new Date().toISOString();
    const reserveError = await reserveStockAndCreateOrder({
      uid,
      cart,
      coupon,
      orderRef,
      custos: custosDoFrete(shippingChoice),
      maxReservedUnits: maxReservedUnits(settings.maxReservedUnitsPerCustomer),
      order: {
        userId: uid,
        customerName,
        customerEmail,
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
          {
            status: 'payment_initiated',
            at: now,
            note: saved
              ? `Cartão salvo ${saved.card.brand} final ${saved.card.lastFour} (${parsedInstallments}x)`
              : cardToken
                ? `Cartão no site (${parsedInstallments}x)`
                : `Checkout cartão iniciado (${parsedInstallments}x)`,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    });
    if (reserveError) {
      if (lockedCard) await unlockSavedCard(adminDb, lockedCard);
      return reserveError;
    }

    // Avisa o vendor que alguém iniciou um pagamento (ainda não confirmado).
    // No cartão no site o resultado sai na hora: o aviso é o de pago.
    // Best-effort: nunca deve bloquear ou falhar o checkout do cliente.
    // IMPORTANTE: await de propósito, ver nota em create-pix/route.ts
    // sobre CPU throttling do Cloud Run em chamadas fire-and-forget.
    if (!onSite) {
      await notifySeller({
        title: 'Pagamento iniciado',
        body: `${summarizeOrderItems(verifiedItems)} · R$ ${(totalCents / 100).toFixed(2)} · ${matchedShipping.label}`,
        url: `/painel/pedidos/${orderId}`,
        data: { orderId, event: 'payment_initiated' },
      });
    }
    if (!onSite) {
      await notifyInApp({
        type: 'payment_initiated',
        message: `Checkout de cartão iniciado: ${summarizeOrderItems(verifiedItems)} · R$ ${(totalCents / 100).toFixed(2)}`,
        orderId,
        url: `/painel/pedidos/${orderId}`,
      });
    }

    if (payer?.ok) {
      // Daqui em diante quem cuida da trava é a cobrança.
      lockedCard = null;
      return chargeCardOnSite({
        orderId,
        orderRef,
        uid,
        totalCents,
        installments: parsedInstallments,
        card: saved ? { saved: { id: savedCardId!, token: saved.token } } : { token: cardToken!, save: saveCard },
        env,
        addressKey,
        alert: { email: (userData.email ?? decoded.email ?? '') as string, ip, place: requestPlace(req.headers) ?? '' },
        customer: payer.pagador,
        sandbox: abacateSandbox,
        rollback: async () => {
          await rollbackUnpaidOrder(orderId);
        },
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
    if (!productRes.ok) {
      console.error('AbacatePay product status:', productRes.status, 'body:', productText.slice(0, 1000));
    }

    const abacateProduct = productRes.ok ? parseAbacateData<{ id?: string }>(productText) : null;
    if (!abacateProduct?.id) {
      await rollbackUnpaidOrder(orderId);
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    // ── Upsert customer on AbacatePay ─────────────────────────────────────────
    let customerId: string | undefined;
    const cadastro = pagadorDoCadastro(userData);
    if (cadastro.email && cadastro.taxId) {
      try {
        const custRes = await fetch(`${ABACATEPAY_BASE}/customers/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ABACATEPAY_KEY}`,
          },
          body: JSON.stringify(cadastro),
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
    if (!checkRes.ok) {
      console.error('AbacatePay checkout status:', checkRes.status, 'body:', providerErrorBody(false, checkText));
    }

    const checkout = checkRes.ok ? parseAbacateData<{ id?: string; url?: string }>(checkText) : null;
    if (!checkout?.id || !checkout.url) {
      Sentry.captureMessage('AbacatePay recusou create checkout', {
        level: 'error',
        tags: { route: 'create-checkout', abacatePayStatus: String(checkRes.status) },
        extra: { orderId, responseBody: providerErrorBody(checkRes.ok, checkText) },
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
    if (lockedCard) await unlockSavedCard(adminDb, lockedCard);
    console.error('create-checkout error:', err);
    Sentry.captureException(err, { tags: { route: 'create-checkout' } });
    return NextResponse.json({ error: 'Não foi possível concluir agora. Tente de novo.' }, { status: 500 });
  }
}

// Mensagens da AbacatePay (docs: Criar cobrança Cartão) para o cliente.
function cardErrorMessage(error: string): { message: string; code: string } {
  const e = error.toLowerCase();
  if (e.includes('token')) {
    return { code: 'TOKEN_EXPIRED', message: 'Os dados do cartão expiraram. Confira e toque em pagar de novo.' };
  }
  if (e.includes('amount')) {
    return { code: 'AMOUNT_CHANGED', message: 'O valor do pedido mudou. Confira o total e tente de novo.' };
  }
  if (e.includes('card_transparents') || e.includes('not available')) {
    return {
      code: 'UNAVAILABLE',
      message: 'O pagamento com cartão no site está indisponível agora. Use a página de pagamento.',
    };
  }
  return {
    code: 'DECLINED',
    message: 'Não foi possível processar o pagamento com este cartão. Confira os dados ou tente outro cartão.',
  };
}

async function chargeCardOnSite(input: {
  orderId: string;
  orderRef: FirebaseFirestore.DocumentReference;
  uid: string;
  /** Cartão digitado agora (`ctok_`, e se o cliente pediu para salvar) ou um salvo. */
  card: { token: string; save: boolean } | { saved: { id: string; token: string } };
  env: CardEnv;
  /** Endereço de entrega (cardAddressKey): o cartão aprovado fica liberado para ele. */
  addressKey: string;
  /** Para o e-mail de cartão salvo. */
  alert: { email: string; ip: string; place: string };
  totalCents: number;
  installments: number;
  /** Do cadastro (pagadorDaConta), já só com dígitos no CPF e no celular. */
  customer: Pagador;
  sandbox: boolean;
  rollback: () => Promise<void>;
}) {
  const { orderId, orderRef } = input;
  const savedCard = 'saved' in input.card ? input.card.saved : null;
  const res = await createCardCharge({
    ...(savedCard ? { cardToken: savedCard.token } : { token: (input.card as { token: string }).token }),
    amount: input.totalCents,
    installments: input.installments,
    customer: input.customer,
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
        extra: { orderId, error: providerErrorBody(false, res.error, 500) },
      });
      const at = new Date().toISOString();
      const b = adminDb.batch();
      b.update(orderRef, {
        updatedAt: at,
        ...timelineNoPedido(b, orderRef, {
          status: 'payment_processing',
          at,
          note: 'Cartão em análise: sem resposta imediata da AbacatePay',
        }),
      });
      await b.commit().catch(() => {});
      // A trava do cartão salvo fica até vencer: não cobrar de novo antes de saber.
      return NextResponse.json({ orderId, status: 'processing' }, { status: 202 });
    }
    if (savedCard) await unlockSavedCard(adminDb, savedCard.id);
    await input.rollback();
    // Cartão salvo que a AbacatePay não conhece mais (outra loja, outro
    // ambiente, apagado): sai da conta para não aparecer de novo.
    if (savedCard && /card token not found/i.test(res.error)) {
      await deleteSavedCard(adminDb, input.uid, savedCard.id).catch(() => {});
      return NextResponse.json(
        { error: 'Esse cartão não está mais disponível. Use outro cartão.', code: 'SAVED_CARD_GONE' },
        { status: 402 },
      );
    }
    const { code, message } = savedCard
      ? {
          code: 'DECLINED',
          message:
            'O cartão salvo foi recusado (pode ter vencido, sido bloqueado ou estar sem limite). Use outro cartão.',
        }
      : cardErrorMessage(res.error);
    if (res.status === 401 || res.status === 403 || code === 'UNAVAILABLE') {
      Sentry.captureMessage('AbacatePay recusou cartão no site (configuração)', {
        level: 'error',
        tags: { route: 'create-checkout', abacatePayStatus: String(res.status) },
        extra: { orderId, error: providerErrorBody(false, res.error, 500) },
      });
      return NextResponse.json(
        {
          error: 'O pagamento com cartão no site está indisponível agora. Use a página de pagamento.',
          code: 'UNAVAILABLE',
        },
        { status: 503 },
      );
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
  await orderRef
    .update({
      'payment.txId': charge.id,
      ...(charge.brand ? { 'payment.cardBrand': String(charge.brand).slice(0, 20) } : {}),
      ...(charge.lastFour ? { 'payment.cardLastFour': String(charge.lastFour).slice(-4) } : {}),
      updatedAt: at,
    })
    .catch(err =>
      Sentry.captureException(err, { tags: { route: 'create-checkout', step: 'save-charge' }, extra: { orderId } }),
    );

  // Cobrança criada: solta a trava do salvo e marca o uso.
  if (savedCard) await touchSavedCard(adminDb, savedCard.id).catch(() => {});
  // Cartão digitado e aprovado (passou pelo 3DS): guarda se o cliente pediu;
  // se já estava salvo, troca o cardToken e libera este endereço. Em
  // análise não guarda: pode ser recusado depois. Nunca derruba a resposta.
  const approved = charge.status === 'APPROVED' || charge.status === 'PAID';
  if (approved && !savedCard && charge.cardToken) {
    const save = 'save' in input.card && input.card.save;
    try {
      const stored = await saveCardFromCharge(adminDb, input.uid, input.env, charge, {
        addressKey: input.addressKey,
        onlyExisting: !save,
      });
      if (stored?.created && input.alert.email) {
        await notifyCardSaved({
          to: input.alert.email,
          brand: stored.brand,
          lastFour: stored.lastFour,
          ip: input.alert.ip,
          place: input.alert.place,
        }).catch(err => console.error('[create-checkout] alerta de cartão salvo falhou:', err));
      }
    } catch (err) {
      Sentry.captureException(err, { tags: { route: 'create-checkout', step: 'save-card' }, extra: { orderId } });
    }
  }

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
