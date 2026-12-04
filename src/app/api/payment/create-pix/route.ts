import { NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { withPii } from '@/lib/piiCrypto';
import { getSettings, getPauseNoticeNow } from '@/lib/settings';
import { rateLimit, rateLimitRetryAfter } from '@/lib/rateLimit';
import { randomBytes } from 'crypto';
import { tooManyRequests, validateBody, getClientIp } from '@/lib/security';
import { sanitizePixDescription } from '@/lib/abacatepay';
import { normalizeAddressKey } from '@/lib/fraudSignals';
import { rollbackUnpaidOrder } from '@/lib/orders/rollbackOrder';
import { carrierName } from '@/lib/carriers';
import { notifySeller } from '@/lib/push/notifySeller';
import { notifyInApp } from '@/lib/push/notifyInApp';
import { summarizeOrderItems } from '@/lib/push/summarizeOrderItems';
import { computePixDiscountCents, computePixTotalCents } from '@/lib/orderPricing';
import { createPixSchema } from './schema';
import { watchPixFee } from '@/lib/orders/gatewayFeeWatch';
import { sendEmail, emailEnabled } from '@/lib/email';
import { buildPixPending } from '@/lib/email/orderStatusEmails';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { guardGuestPayment, isUnverifiedAccount } from '@/lib/guestGuard';
import { guestOrderLink } from '@/lib/guestAccess';
import { requireTrustedLogin } from '@/lib/auth/loginTicket';
import { abacatePayKey, parseAbacateData } from '@/lib/abacatepayApi';
import { loadVerifiedCart, quoteCartCoupon, chooseShipping, deliveryFields, pendingLimitResponse, reserveStockAndCreateOrder } from '@/lib/orders/placeOrder';


const ABACATEPAY_BASE = 'https://api.abacatepay.com/v2';

async function createPixWithRetry(call: () => Promise<Response>): Promise<Response> {
  try {
    const res = await call();
    if (res.status < 500 && res.status !== 429) return res;
  } catch { /* timeout/rede: tenta de novo abaixo */ }
  await new Promise(r => setTimeout(r, 800));
  // Segunda falha de rede vira resposta de erro: quem chama já sabe desfazer
  // o pedido (liberar estoque e cupom) em vez de deixar tudo reservado.
  return call().catch(() => new Response(JSON.stringify({ error: 'timeout' }), { status: 504 }));
}
// Ambiente da AbacatePay é decidido por qual API key é usada (chave de Dev
// Mode vs produção), não por outra base URL. settings.abacatePaySandboxMode
// (editável em /painel/configuracoes) escolhe qual env var usar, sem
// precisar de novo deploy — mesmo padrão do toggle uberDirectSandboxMode.

export async function POST(req: NextRequest) {
  // Rate limit duplo: por IP e por usuário (aplicado após auth)
  const ip = getClientIp(req);
  if (!await rateLimit(`pix:ip:${ip}`, 20, 60 * 60 * 1000)) {
    return tooManyRequests(rateLimitRetryAfter(`pix:ip:${ip}`));
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Sua sessão expirou. Entre de novo.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1], true); // checkRevoked
    const uid = decoded.uid;

    // Convidado: precisa ter feito o registro com reCAPTCHA; limite por IP.
    const guestBlock = await guardGuestPayment(decoded, ip);
    if (guestBlock) return guestBlock;
    // Senha usada direto no Firebase, sem a checagem do site: não compra no
    // nome da conta. O pedido e a nota fiscal sairiam com o nome e o CPF da
    // pessoa, para entregar onde o invasor quisesse.
    const untrusted = await requireTrustedLogin(adminDb, decoded);
    if (untrusted) return untrusted;

    // Rate limit por usuário (mais restrito, 5 PIX por hora)
    if (!await rateLimit(`pix:uid:${uid}`, 5, 60 * 60 * 1000)) {
      return tooManyRequests(rateLimitRetryAfter(`pix:uid:${uid}`));
    }

    const settings = await getSettings();
    // Vendas pausadas no painel: nenhum pedido novo é criado.
    const paused = await getPauseNoticeNow();
    if (paused) return NextResponse.json({ error: paused, code: 'sales_paused' }, { status: 503 });
    const abacateSandbox = !!settings.abacatePaySandboxMode;
    const ABACATEPAY_KEY = abacatePayKey(abacateSandbox);

    const parsedBody = await validateBody(req, createPixSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { address, shipping } = parsedBody.data;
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

    // ── Desconto PIX (calculado no servidor, lido das configurações). Depois
    // do cupom: os dois juntos nunca passam do valor dos produtos.
    const pixDiscountCents = computePixDiscountCents(productsCents, settings, couponDiscountCents);

    const amountCents = computePixTotalCents({ productsCents, pixDiscountCents, couponDiscountCents, shippingCents });

    if (amountCents <= 0) {
      return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
    }

    // ── Idempotência: evita pedido duplicado por duplo-clique/duas abas ──────
    // Sem isso, dois cliques rápidos geravam dois pedidos "pending_payment"
    // independentes, cada um reservando estoque do mesmo carrinho — o
    // segundo só seria liberado quando o cron de expiração rodasse.
    // Só reaproveita se: mesmo usuário, PIX, criado há pouco (evita reusar
    // um pedido antigo esquecido) E com o MESMO valor calculado agora
    // (evita devolver um PIX de valor desatualizado se o carrinho mudou
    // entre as duas tentativas).
    {
      const recentCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const existingSnap = await adminDb.collection('orders')
        .where('userId', '==', uid)
        .where('status', '==', 'pending_payment')
        .where('payment.method', '==', 'pix')
        .orderBy('createdAt', 'desc')
        .limit(1)
        .get();
      const existing = existingSnap.docs[0]?.data();
      if (
        existing &&
        existing.createdAt > recentCutoff &&
        existing.totalCents === amountCents &&
        existing.payment?.pixQrCode
      ) {
        return NextResponse.json({
          orderId: existingSnap.docs[0].id,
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
    } });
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
    const hasAllCustomerFields = userData.email && userData.cpf && userData.phone &&
      (userData.displayName ?? userData.name);
    const customerData = hasAllCustomerFields ? {
      name: userData.displayName ?? userData.name,
      email: userData.email,
      taxId: userData.cpf,
      cellphone: userData.phone,
    } : undefined;

    const pixPayload: Record<string, unknown> = {
      method: 'PIX',
      data: {
        amount: amountCents,
        // Sanitiza pra nunca mandar caractere fora do que a AbacatePay aceita
        // (bug real: "·" travava o PIX; nomes com acento tem o mesmo risco).
        description: sanitizePixDescription(
          `Pedido #${orderId.slice(-8).toUpperCase()} - frete ${carrierName(matchedShipping.carrier)}${abacateSandbox ? ' - TESTE' : ''}`
        ),
        expiresIn: 900,
        externalId: orderId,
        ...(customerData ? { customer: customerData } : {}),
      },
    };

    // Timeout e uma nova tentativa em falha de rede/5xx: com o mesmo externalId
    // a AbacatePay devolve o PIX pendente já criado em vez de outro (docs v2),
    // então repetir não gera cobrança dupla.
    const pixRes = await createPixWithRetry(() => fetch(`${ABACATEPAY_BASE}/transparents/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ABACATEPAY_KEY}`,
      },
      body: JSON.stringify(pixPayload),
      signal: AbortSignal.timeout(20_000),
    }));

    const pixText = await pixRes.text();
    // Só o status: o corpo traz o código PIX e dados do cliente, que não
    // devem ir pro log (em erro ele vai pro Sentry, logo abaixo).
    console.log('AbacatePay status:', pixRes.status);

    if (!pixRes.ok) {
      // Sem isso, o motivo real (o que a AbacatePay respondeu) só ia pro
      // console.log do servidor — invisível pra qualquer pessoa fora de
      // quem tem acesso ao Cloud Run. Próxima vez que isso acontecer,
      // aparece no Sentry com o status e o corpo da resposta.
      Sentry.captureMessage('AbacatePay recusou create PIX', {
        level: 'error',
        tags: { route: 'create-pix', abacatePayStatus: String(pixRes.status) },
        extra: { orderId, responseBody: pixText.slice(0, 1000) },
      });
      await rollbackUnpaidOrder(orderId);
      return NextResponse.json({ error: 'Não foi possível iniciar o pagamento. Tente de novo.' }, { status: 502 });
    }

    const pix = parseAbacateData<{ id?: string; brCode?: string; brCodeBase64?: string; expiresAt?: string; platformFee?: number }>(pixText);
    if (!pix?.id || !pix.brCode) {
      Sentry.captureMessage('AbacatePay respondeu PIX sem o código', {
        level: 'error',
        tags: { route: 'create-pix', abacatePayStatus: String(pixRes.status) },
        extra: { orderId, responseBody: pixText.slice(0, 300) },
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
    const pendingEmailTo = isUnverifiedAccount(decoded) ? undefined : (userData.email as string | undefined) || decoded.email;
    if (emailEnabled() && pendingEmailTo && pix.brCode) {
      const firstName = String(userData.name ?? userData.displayName ?? '').split(' ')[0] || 'cliente';
      const payload = buildPixPending(
        { id: orderId, items: verifiedItems, totalCents: amountCents, productsCents, shippingCents, pixDiscountCents, couponDiscountCents, couponCode: couponCode ?? undefined },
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
