import { randomBytes } from 'crypto';

import * as Sentry from '@sentry/nextjs';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { guestOrderLink } from '@/lib/auth/guestAccess';
import { isUnverifiedAccount } from '@/lib/auth/guestGuard';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildPixPending } from '@/lib/email/orderStatusEmails';
import { sendEmail, emailEnabled } from '@/lib/email/send';
import { watchPixFee } from '@/lib/orders/gatewayFeeWatch';
import { openPayment, orderCustomer } from '@/lib/orders/openPayment';
import { completePayer, payerFromProfile } from '@/lib/orders/payer';
import { recentPendingOrder, pendingLimitResponse } from '@/lib/orders/pendingOrders';
import { quoteOrder, deliveryFields, shippingCosts, reserveStockAndCreateOrder } from '@/lib/orders/placeOrder';
import { orderDoc } from '@/lib/orders/repository.server';
import { maxReservedUnits } from '@/lib/orders/reservedUnits';
import { rollbackUnpaidOrder } from '@/lib/orders/rollbackOrder';
import { isSameOrderRequest } from '@/lib/orders/sameOrder';
import { totalWentUp } from '@/lib/orders/totalChanged';
import { sanitizePixDescription } from '@/lib/payments/abacatepay';
import { ABACATEPAY_BASE, createPixWithRetry, parseAbacateData } from '@/lib/payments/abacatepayApi';
import { normalizeAddressKey } from '@/lib/payments/fraudSignals';
import { computePixDiscountCents, computePixTotalCents } from '@/lib/payments/orderPricing';
import { logInfo } from '@/lib/platform/log';
import { validateBody, getClientIp } from '@/lib/platform/security';
import { providerErrorBody } from '@/lib/platform/sentryPrivacy';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { notifySeller } from '@/lib/push/notifySeller';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { carrierName } from '@/lib/shipping/carriers';

import { createPixSchema } from './schema';

// Ambiente da AbacatePay é decidido por qual API key é usada (chave de Dev
// Mode vs produção), não por outra base URL. settings.abacatePaySandboxMode
// (editável em /painel/configuracoes) escolhe qual env var usar, sem
// precisar de novo deploy — mesmo padrão do toggle uberDirectSandboxMode.

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  try {
    // 5 PIX por hora por conta.
    const caller = await openPayment(req, ip, { name: 'pix', perIpPerHour: 20, perUserPerHour: 5 });
    if (caller instanceof NextResponse) return caller;
    const { decoded, uid, settings, abacateSandbox, abacateKey: ABACATEPAY_KEY } = caller;

    const parsedBody = await validateBody(req, createPixSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { address, shipping, expectedTotalCents } = parsedBody.data;

    const quote = await quoteOrder(uid, decoded, settings, address.cep, shipping.carrier);
    if (quote instanceof NextResponse) return quote;
    const { cart, coupon, shippingChoice } = quote;
    const { verifiedItems, productsCents } = cart;
    const { couponDiscountCents, couponCode } = coupon;
    const { matchedShipping } = shippingChoice;
    const shippingCents = matchedShipping.priceCents;

    // ── Desconto PIX (calculado no servidor, lido das configurações). Depois
    // do cupom: os dois juntos nunca passam do valor dos produtos.
    const pixDiscountCents = computePixDiscountCents(productsCents, settings, couponDiscountCents);

    const amountCents = computePixTotalCents({ productsCents, pixDiscountCents, couponDiscountCents, shippingCents });

    if (amountCents <= 0) {
      return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
    }

    const wentUp = totalWentUp(expectedTotalCents, amountCents, coupon);
    if (wentUp) return wentUp;

    // ── Idempotência: evita pedido duplicado por duplo-clique/duas abas ──────
    // Sem isso, dois cliques rápidos geravam dois pedidos "pending_payment"
    // independentes, cada um reservando estoque do mesmo carrinho — o
    // segundo só seria liberado quando o cron de expiração rodasse.
    // Só reaproveita se: mesmo usuário, PIX, criado há pouco (evita reusar
    // um pedido antigo esquecido) E com o MESMO valor calculado agora
    // (evita devolver um PIX de valor desatualizado se o carrinho mudou
    // entre as duas tentativas).
    {
      const recent = await recentPendingOrder(uid, 'pix');
      const existing = recent?.data;
      if (
        recent &&
        existing &&
        isSameOrderRequest(existing, {
          items: verifiedItems,
          address,
          carrier: matchedShipping.carrier,
          couponCode,
          totalCents: amountCents,
        }) &&
        existing.payment?.pixQrCode
      ) {
        return NextResponse.json({
          orderId: recent.id,
          txId: existing.payment.txId,
          qrCode: existing.payment.pixQrCode,
          copyPaste: existing.payment.pixCopyPaste,
          // Gravado como Date (vira Timestamp no Firestore): mandar o objeto
          // cru virava {_seconds,...} no JSON e o modal não contava o prazo.
          expiresAt: existing.payment.expiresAt?.toDate?.().toISOString() ?? existing.payment.expiresAt ?? undefined,
          totalCents: amountCents,
        });
      }
    }

    const overLimit = await pendingLimitResponse(uid);
    if (overLimit) return overLimit;

    const { userData, customerName, customerEmail } = await orderCustomer(uid);

    const orderId = `ord_${randomBytes(8).toString('hex')}`;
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
        discountCents: pixDiscountCents + couponDiscountCents,
        pixDiscountCents,
        couponDiscountCents,
        ...(couponCode ? { couponCode } : {}),
        totalCents: amountCents,
        clientIp: ip,
        addressKey: normalizeAddressKey(address),
        payment: { method: 'pix', abacateSandbox },
        ...deliveryFields(shippingChoice),
        timeline: [
          { status: 'created', at: now, note: 'Pedido criado' },
          { status: 'payment_initiated', at: now, note: 'PIX gerado' },
        ],
        createdAt: now,
        updatedAt: now,
      },
    });
    if (reserveError) return reserveError;

    // Avisa o vendor que alguém iniciou um pagamento PIX (ainda não confirmado).
    // Best-effort: nunca deve bloquear ou falhar o checkout do cliente.
    // IMPORTANTE: await de propósito. Em Cloud Run, sem "CPU always
    // allocated", a CPU é pausada assim que a resposta é enviada, uma
    // chamada "fire and forget" aqui seria interrompida no meio e o push
    // nunca chegaria a ser enviado, sem gerar nenhum log.
    await notifySeller({
      title: 'Pagamento PIX iniciado',
      body: `${summarizeOrderItems(verifiedItems)} · R$ ${(amountCents / 100).toFixed(2)} · ${matchedShipping.label}`,
      url: `/painel/pedidos/${orderId}`,
      data: { orderId, event: 'payment_initiated' },
    });
    await notifyInApp({
      type: 'payment_initiated',
      message: `PIX gerado: ${summarizeOrderItems(verifiedItems)} · R$ ${(amountCents / 100).toFixed(2)}`,
      orderId,
      url: `/painel/pedidos/${orderId}`,
    });

    // ── AbacatePay v2, POST /transparents/create ─────────────────────────────
    // Only include customer if we have at least email; metadata must be omitted
    // if not needed (API rejects unknown object shapes with 422)
    // For PIX, customer requires ALL fields (name, email, taxId, cellphone)
    // Only include customer if we have everything; otherwise omit entirely
    // Nome do mesmo jeito que no pedido; CPF e celular só se válidos.
    const customerData = completePayer(payerFromProfile(userData));

    const pixPayload: Record<string, unknown> = {
      method: 'PIX',
      data: {
        amount: amountCents,
        // Sanitiza pra nunca mandar caractere fora do que a AbacatePay aceita
        // (bug real: "·" travava o PIX; nomes com acento tem o mesmo risco).
        description: sanitizePixDescription(
          `Pedido #${orderId.slice(-8).toUpperCase()} - frete ${carrierName(matchedShipping.carrier)}${abacateSandbox ? ' - TESTE' : ''}`,
        ),
        expiresIn: 900,
        externalId: orderId,
        ...(customerData ? { customer: customerData } : {}),
      },
    };

    // Timeout e uma nova tentativa em falha de rede/5xx: com o mesmo externalId
    // a AbacatePay devolve o PIX pendente já criado em vez de outro (docs v2),
    // então repetir não gera cobrança dupla.
    const pixRes = await createPixWithRetry(() =>
      fetch(`${ABACATEPAY_BASE}/transparents/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ABACATEPAY_KEY}`,
        },
        body: JSON.stringify(pixPayload),
        signal: AbortSignal.timeout(20_000),
      }),
    );

    const pixText = await pixRes.text();
    // Só o status: o corpo traz o código PIX e dados do cliente, que não
    // devem ir pro log (em erro ele vai pro Sentry, logo abaixo).
    logInfo('AbacatePay status:', pixRes.status);

    if (!pixRes.ok) {
      // Sem isso, o motivo real (o que a AbacatePay respondeu) só ia pro
      // console.log do servidor — invisível pra qualquer pessoa fora de
      // quem tem acesso ao Cloud Run. Próxima vez que isso acontecer,
      // aparece no Sentry com o status e o corpo da resposta.
      Sentry.captureMessage('AbacatePay recusou create PIX', {
        level: 'error',
        tags: { route: 'create-pix', abacatePayStatus: String(pixRes.status) },
        extra: { orderId, responseBody: providerErrorBody(pixRes.ok, pixText) },
      });
      await rollbackUnpaidOrder(orderId);
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    const pix = parseAbacateData<{
      id?: string;
      brCode?: string;
      brCodeBase64?: string;
      expiresAt?: string;
      platformFee?: number;
    }>(pixText);
    if (!pix?.id || !pix.brCode) {
      Sentry.captureMessage('AbacatePay respondeu PIX sem o código', {
        level: 'error',
        tags: { route: 'create-pix', abacatePayStatus: String(pixRes.status) },
        extra: { orderId, responseBody: providerErrorBody(pixRes.ok, pixText, 300) },
      });
      await rollbackUnpaidOrder(orderId);
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    await orderRef.update({
      'payment.txId': pix.id,
      'payment.pixQrCode': pix.brCodeBase64,
      'payment.pixCopyPaste': pix.brCode,
      'payment.expiresAt': pix.expiresAt ? new Date(pix.expiresAt) : null,
      ...(Number.isInteger(pix.platformFee) ? { 'payment.gatewayFeeCents': pix.platformFee } : {}),
      updatedAt: new Date().toISOString(),
    });
    // Taxa de verdade desta cobrança: mantém a salva no painel em dia.
    if (!abacateSandbox) await watchPixFee(pix.platformFee);

    // "Recebemos seu pedido, falta o PIX": só aqui, na criação do pedido (o
    // caminho de reaproveitar um PIX recente retorna antes e não reenvia).
    // Best-effort: falha de e-mail não pode impedir o cliente de pagar.
    // E-mail que ninguém confirmou (conta criada direto no Firebase) não
    // recebe: a loja não manda e-mail em nome dela para qualquer endereço.
    // O PIX aparece na tela do mesmo jeito.
    const pendingEmailTo = isUnverifiedAccount(decoded)
      ? undefined
      : (userData.email as string | undefined) || decoded.email;
    if (emailEnabled() && pendingEmailTo && pix.brCode) {
      const firstName = String(userData.name ?? userData.displayName ?? '').split(' ')[0] || 'cliente';
      const payload = buildPixPending(
        {
          id: orderId,
          items: verifiedItems,
          totalCents: amountCents,
          productsCents,
          shippingCents,
          pixDiscountCents,
          couponDiscountCents,
          couponCode: couponCode ?? undefined,
        },
        firstName,
        { copyPaste: pix.brCode, expiresAt: pix.expiresAt, qrCode: pix.brCodeBase64 },
        guestOrderLink(orderId, uid, userData),
      );
      await sendEmail({
        to: pendingEmailTo,
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        attachments: payload.attachments,
        from: 'noreply',
        replyTo: CONTACT_EMAIL,
      }).catch(err => console.error('[create-pix] falha ao enviar e-mail de pedido recebido (ignorado):', err));
    }

    return NextResponse.json({
      orderId,
      txId: pix.id,
      qrCode: pix.brCodeBase64,
      copyPaste: pix.brCode,
      expiresAt: pix.expiresAt,
      totalCents: amountCents,
    });
  } catch (err) {
    console.error('create-pix error:', err);
    Sentry.captureException(err, { tags: { route: 'create-pix' } });
    return NextResponse.json({ error: 'Não foi possível concluir agora. Tente de novo.' }, { status: 500 });
  }
}
