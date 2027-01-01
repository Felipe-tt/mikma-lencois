import * as Sentry from '@sentry/nextjs';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { isGuestToken } from '@/lib/auth/guestAccess';
import { adminDb } from '@/lib/firebase/admin';
import { openPayment, orderCustomer } from '@/lib/orders/openPayment';
import { payerFromProfile } from '@/lib/orders/payer';
import {
  attemptOr,
  newOrderId,
  onSiteFields,
  orderOfAttempt,
  pendingLimitResponse,
  recentPendingOrder,
} from '@/lib/orders/pendingOrders';
import { quoteOrder, deliveryFields, shippingCosts, reserveStockAndCreateOrder } from '@/lib/orders/placeOrder';
import { quoteCardOrder, warnPixDropped } from '@/lib/orders/quoteCardOrder';
import { orderDoc } from '@/lib/orders/repository.server';
import { maxReservedUnits } from '@/lib/orders/reservedUnits';
import { rollbackUnpaidOrder } from '@/lib/orders/rollbackOrder';
import { isSameOrderRequest } from '@/lib/orders/sameOrder';
import { totalWentUp } from '@/lib/orders/totalChanged';
import { ABACATEPAY_BASE, parseAbacateData } from '@/lib/payments/abacatepayApi';
import { normalizeAddressKey } from '@/lib/payments/fraudSignals';
import {
  computeCardTotalCents,
  cardInstallmentTotalCents,
  cardMinCents,
  maxInstallments,
} from '@/lib/payments/orderPricing';
import { cardAddressKey, cardEnv, lockSavedCard, savedCardToken, unlockSavedCard } from '@/lib/payments/savedCards';
import { requestPlace } from '@/lib/platform/requestPlace';
import { validateBody, getClientIp } from '@/lib/platform/security';
import { providerErrorBody } from '@/lib/platform/sentryPrivacy';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { formatCurrency } from '@/lib/utils/format';

import { accountPayer } from './accountCpf';
import { chargeCardOnSite } from './chargeCard';
import { returnOrigin } from './returnOrigin';
import { createCheckoutSchema } from './schema';

// Ver nota equivalente em create-pix/route.ts.

// Timeout ou erro de rede viram uma resposta 504: os ramos de erro do POST já
// desfazem o pedido (apagam, liberam estoque e cupom). Antes a exceção caía
// no catch geral, que só respondia 500 e deixava tudo reservado.
const networkError = () => new Response(JSON.stringify({ error: 'timeout' }), { status: 504 });

/** Como o cartão entrou, para o histórico do pedido. */
function checkoutLabel(
  saved: { card: { brand: string; lastFour: string } } | null | undefined,
  cardToken: unknown,
): string {
  if (saved) return `Cartão salvo ${saved.card.brand} final ${saved.card.lastFour}`;
  return cardToken ? 'Cartão no site' : 'Checkout cartão iniciado';
}

export async function POST(req: NextRequest) {
  const seen = { pixDropped: false };
  const res = await createCheckout(req, seen);
  return seen.pixDropped && !res.ok ? warnPixDropped(res) : res;
}

async function createCheckout(req: NextRequest, seen: { pixDropped: boolean }): Promise<NextResponse> {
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
      attemptId,
    } = parsedBody.data;
    // Cartão salvo é coisa de conta: convidado não salva nem usa.
    const guest = isGuestToken(decoded);
    const saveCard = !!parsedBody.data.saveCard && !guest;
    const onSite = !!cardToken || !!savedCardId;
    // O mesmo toque em Pagar, repetido porque a resposta se perdeu. Antes de ler
    // o carrinho: se o pagamento entrou, ele já está vazio.
    const answered = await orderOfAttempt(uid, attemptId);
    if (answered) return NextResponse.json(answered);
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

    // Cota o pedido e resolve antes o que a pessoa já tem em aberto desta mesma
    // compra (cartão em análise, PIX gerado). Antes de conferir o valor: o
    // pedido em curso já gastou o cupom, e sem ele parecia outra compra.
    const quote = await quoteCardOrder(uid, onSite, address, seen, () =>
      quoteOrder(uid, decoded, settings, address.cep, shipping.carrier),
    );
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

    const wentUp = onSite ? null : totalWentUp(expectedTotalCents, totalCents, coupon);
    if (wentUp) return wentUp;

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
    // (ver accountPayer); o corpo só confere o CPF do token.
    const payer = onSite && customer ? accountPayer(userData, customer.taxId, decoded.email) : null;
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

    const orderId = newOrderId(uid, attemptId);
    const orderRef = orderDoc(orderId);
    const now = new Date().toISOString();
    const reserveError = await reserveStockAndCreateOrder({
      uid,
      cart,
      coupon,
      orderRef,
      custos: shippingCosts(shippingChoice),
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
          ...onSiteFields(onSite, attemptId),
        },
        ...deliveryFields(shippingChoice),
        timeline: [
          { status: 'created', at: now, note: 'Pedido criado' },
          {
            status: 'payment_initiated',
            at: now,
            note: `${checkoutLabel(saved, cardToken)} (${parsedInstallments}x)`,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    });
    if (reserveError) {
      if (lockedCard) await unlockSavedCard(adminDb, lockedCard);
      return attemptOr(uid, attemptId, reserveError);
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
    const profilePayer = payerFromProfile(userData);
    if (profilePayer.email && profilePayer.taxId) {
      try {
        const custRes = await fetch(`${ABACATEPAY_BASE}/customers/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ABACATEPAY_KEY}`,
          },
          body: JSON.stringify(profilePayer),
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
