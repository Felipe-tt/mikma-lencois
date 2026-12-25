/**
 * POST /api/delivery
 * Despacha um pedido que não depende de código de rastreio manual:
 * - Retirada na loja: o pedido vai direto para 'delivered'
 * - Uber Direct: solicita o entregador
 *
 * Correios e Jadlog são postados na agência e marcados como despachados
 * pelo painel informando o código de rastreio (update-status).
 */

import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { GUEST_EMAIL_LINK_TTL_MS, guestOrderLink } from '@/lib/auth/guestAccess';
import { CONTACT_EMAIL } from '@/lib/email/layout';
import { buildDelivered } from '@/lib/email/orderStatusEmails';
import { sendEmail } from '@/lib/email/send';
import { adminDb } from '@/lib/firebase/admin';
import { comCustosInternos, custosRef } from '@/lib/orders/custosInternos';
import { timelineNoPedido } from '@/lib/orders/gravarTimeline';
import { shippingBlockReason } from '@/lib/orders/shippingBlock';
import type { CustosInternos } from '@/lib/orders/types';
import { withPii } from '@/lib/platform/piiCrypto';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, requireStaff, tooManyRequests, validateBody } from '@/lib/platform/security';
import { STORE_DEFAULTS, type StoreSettings } from '@/lib/settings/storeSettings';
import { toE164Phone } from '@/lib/shared/masks';
import { productWeights } from '@/lib/shipping/productWeights';
import { recordShippingSpent } from '@/lib/shipping/shippingLedger';
import {
  uberCreateDelivery,
  uberCancelDelivery,
  uberDirectConfigured,
  uberQuote,
  buildUberAddress,
  type UberManifestItem,
  uberCreateRejectedStatus,
  uberErrorMessage,
  uberDropoffRules,
  uberItemSize,
} from '@/lib/shipping/uberDirect';
import { limparCorridaUber } from '@/lib/shipping/uberRideReset';
import { staffName } from '@/lib/staff/staffName';
import { formatCurrency } from '@/lib/utils/format';
import type { Order } from '@/types';

import { dispatchSchema, cancelDeliverySchema } from './schema';

async function getStoreSettings(): Promise<StoreSettings> {
  const snap = await adminDb.collection('settings').doc('store').get();
  return { ...STORE_DEFAULTS, ...(snap.exists ? snap.data() : {}) } as StoreSettings;
}

export async function POST(req: NextRequest) {
  try {
    const decoded = await requireStaff(req);
    if (decoded instanceof NextResponse) return decoded;

    const ip = getClientIp(req);
    const rlKey = `delivery:${ip}`;
    if (!(await rateLimit(rlKey, 30, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(rlKey));

    const parsedBody = await validateBody(req, dispatchSchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { orderId, carrier: bodyCarrier } = parsedBody.data;

    const [orderSnap, settings] = await Promise.all([
      adminDb.collection('orders').doc(orderId).get(),
      getStoreSettings(),
    ]);

    if (!orderSnap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });

    const order = { id: orderSnap.id, ...orderSnap.data() } as Order;

    if (!['paid', 'preparing'].includes(order.status)) {
      // Sem o status em inglês ("paid", "shipped") na tela da vendedora.
      return NextResponse.json(
        { error: 'Este pedido não está esperando envio. Atualize a página para ver em que pé ele está.' },
        { status: 409 },
      );
    }
    const blocked = shippingBlockReason(order, { nfeProducao: settings.nfeEnvironment === 'producao' });
    if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });

    // Prioridade: body (painel) → selectedShipping (escolha do cliente) → delivery.carrier → fallback
    const orderAny = order as unknown as { selectedShipping?: { carrier?: string } };
    const carrier = bodyCarrier ?? orderAny.selectedShipping?.carrier ?? order.delivery?.carrier ?? 'correios_pac';

    // ── Retirada na loja ────────────────────────────────────────────────────
    if (carrier === 'pickup') {
      // A retirada é a própria entrega: vai direto pra 'delivered'. Antes
      // parava em 'shipped' ("A caminho") e dependia de um segundo clique
      // que, esquecido, deixava o pedido a caminho pra sempre.
      const orderRef = adminDb.collection('orders').doc(orderId);
      // Relê na transação o status e as travas de envio: o cliente pode ter
      // desistido da compra (ou o pagamento ter sido estornado) depois da
      // checagem acima, e o pedido saía como "retirado" mesmo assim.
      const ok = await adminDb.runTransaction(async (tx): Promise<true | 'despachado' | string> => {
        const fresh = await tx.get(orderRef);
        const atual = fresh.data();
        if (!atual || !['paid', 'preparing'].includes(atual.status)) return 'despachado';
        const travado = shippingBlockReason(atual, { nfeProducao: settings.nfeEnvironment === 'producao' });
        if (travado) return travado;
        const at = new Date().toISOString();
        tx.update(orderRef, {
          status: 'delivered',
          'delivery.carrier': 'pickup',
          'delivery.trackingCode': null,
          'delivery.dispatchedAt': FieldValue.serverTimestamp(),
          'delivery.deliveredAt': FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          timeline: FieldValue.arrayUnion({ status: 'delivered', at, note: 'Cliente retirou na loja' }),
        });
        return true;
      });
      if (ok === 'despachado') {
        return NextResponse.json({ error: 'Este pedido já foi despachado. Atualize a página.' }, { status: 409 });
      }
      if (ok !== true) return NextResponse.json({ error: ok }, { status: 409 });

      // E-mail de entregue (best-effort, o pedido já foi atualizado).
      try {
        const uSnap = await adminDb.collection('users').doc(order.userId).get();
        const userData = uSnap.data() as { email?: string; name?: string; guest?: boolean } | undefined;
        if (userData?.email) {
          const firstName = (userData.name ?? '').split(' ')[0] || 'cliente';
          const payload = buildDelivered(
            { ...order, status: 'delivered' },
            firstName,
            guestOrderLink(orderId, order.userId, userData, GUEST_EMAIL_LINK_TTL_MS),
          );
          await sendEmail({
            to: userData.email,
            subject: payload.subject,
            html: payload.html,
            text: payload.text,
            from: 'noreply',
            replyTo: CONTACT_EMAIL,
          });
        }
      } catch (err) {
        console.error('[delivery] e-mail de retirada falhou:', err);
      }
      return NextResponse.json({ carrier: 'pickup', trackingCode: null, labelUrl: null, status: 'delivered' });
    }

    // ── Entrega Uber Direct ──────────────────────────────────────────────────
    if (carrier === 'uber_direct') {
      const uberSandbox = !!settings.uberDirectSandboxMode;
      if (!uberDirectConfigured(uberSandbox)) {
        // Os nomes das variáveis ficam só no log do servidor.
        console.error(
          uberSandbox
            ? '[delivery] Uber desligada: UBER_DIRECT_SANDBOX_CLIENT_ID / SECRET / CUSTOMER_ID ausentes'
            : '[delivery] Uber desligada: UBER_DIRECT_CLIENT_ID / SECRET / CUSTOMER_ID ausentes',
        );
        return NextResponse.json(
          { error: 'A entrega pela Uber não está ligada na loja. Avise quem cuida do site.' },
          { status: 503 },
        );
      }

      const addr = order.address;
      if (!addr?.street || !addr?.number) {
        return NextResponse.json({ error: 'Endereço do cliente incompleto para Uber Direct' }, { status: 400 });
      }

      // Busca dados do cliente (nome + telefone)
      const userSnap = await adminDb.collection('users').doc(order.userId).get();
      const userData = withPii(userSnap.data());
      const customerName =
        (order.customerName as string | undefined) || (userData.name as string | undefined) || 'Cliente';
      // Sem celular no cadastro, o entregador liga para a loja (antes ia um
      // número inventado, de alguém qualquer).
      const customerPhone = toE164Phone((userData.phone as string | undefined) || settings.storePhone || '47000000000');

      // Monta endereços no formato JSON string exigido pela API Uber Direct
      const pickupAddress = buildUberAddress({
        street: settings.storeAddress ?? '',
        number: settings.storeNumber ?? '',
        complement: settings.storeComplement,
        neighborhood: settings.storeNeighborhood,
        city: settings.storeCity ?? '',
        state: settings.storeState ?? '',
        zipCode: settings.originCep ?? '',
      });

      const dropoffAddress = buildUberAddress({
        street: addr.street ?? '',
        number: addr.number ?? '',
        complement: addr.complement,
        neighborhood: addr.neighborhood,
        city: addr.city ?? '',
        state: addr.state ?? '',
        zipCode: addr.cep ?? '',
      });

      // manifest_items é OBRIGATÓRIO, array com cada item do pedido
      // Peso e caixa de cada peça (do cadastro do produto), para a Uber
      // mandar um veículo que caiba o pedido (doc: dimensions + weight).
      const weights = await productWeights(order.items.map(i => i.productId));
      const manifestItems: UberManifestItem[] = order.items.map(i => ({
        name: `${i.productName}${i.variant ? ` (${i.variant.size} ${i.variant.colorName ?? i.variant.color})` : ''}`.slice(
          0,
          80,
        ),
        quantity: i.quantity,
        price: i.unitPrice,
        ...uberItemSize(weights.get(i.productId)),
      }));

      // ── Recotação obrigatória no momento do despacho ──────────────────────
      // O quoteId salvo no checkout expira em minutos (ver uberDirect.ts).
      // Como o despacho normalmente acontece horas/dias depois, esse quoteId
      // já está vencido e a Uber ignoraria o preço antigo, cobrando o valor
      // atual do cartão sem aviso. Por isso sempre recotamos aqui e
      // comparamos com o que o cliente já pagou, ANTES de criar a entrega
      // (que é o momento em que o cartão é cobrado de verdade).
      let freshQuoteId: string | undefined;
      let currentFeeCents: number;
      try {
        const freshQuote = await uberQuote(pickupAddress, dropoffAddress, uberSandbox);
        freshQuoteId = freshQuote.quoteId;
        currentFeeCents = freshQuote.feeCents;
      } catch (err) {
        return NextResponse.json(
          { error: `Não foi possível recotar o frete Uber Direct antes do despacho: ${uberErrorMessage(err)}.` },
          { status: 502 },
        );
      }

      // Compara com o custo cotado no checkout (realPriceCents), não com o
      // que o cliente pagou: com frete grátis o cobrado é 0 e todo despacho
      // pedia confirmação de "custo acima do frete", mesmo sem a Uber ter
      // subido o preço. O frete grátis já é limitado pelo caixa de frete.
      // Custo fica no documento de custos (lib/orders/custosInternos.ts);
      // pedido antigo ainda o tem no próprio pedido.
      const custos = (await custosRef(adminDb.collection('orders').doc(orderId)).get()).data() as
        CustosInternos | undefined;
      const chargedCents = comCustosInternos(order.delivery, custos).realPriceCents ?? order.delivery?.priceCents ?? 0;
      const marginCents = Math.max(
        settings.uberOverspendMarginCents ?? 0,
        Math.round(chargedCents * ((settings.uberOverspendMarginPct ?? 0) / 100)),
      );
      const overspendCents = currentFeeCents - chargedCents;

      if (overspendCents > marginCents && !parsedBody.data.forceOverspend) {
        return NextResponse.json(
          {
            error: 'overspend_confirmation_required',
            message: `O custo atual da Uber Direct (${formatCurrency(currentFeeCents)}) é maior do que o cotado no checkout (${formatCurrency(chargedCents)}), acima da margem tolerada (${formatCurrency(marginCents)}). Confirme para despachar mesmo assim.`,
            chargedCents,
            currentFeeCents,
            marginCents,
            overspendCents,
          },
          { status: 409 },
        );
      }

      // Trava o despacho antes de chamar a Uber: dois toques (ou duas
      // pessoas da equipe) criavam duas corridas, e as duas eram cobradas.
      const orderRef = adminDb.collection('orders').doc(orderId);
      const LOCK_MS = 2 * 60 * 1000;
      const locked = await adminDb.runTransaction(async tx => {
        const fresh = await tx.get(orderRef);
        const data = fresh.data() ?? {};
        if (!['paid', 'preparing'].includes(data.status)) return 0;
        const d = (data.delivery ?? {}) as { dispatchLockAt?: number; uberAttempts?: number };
        if (Date.now() - (d.dispatchLockAt ?? 0) < LOCK_MS) return 0;
        // A tentativa só avança quando a corrida anterior é cancelada (aqui
        // embaixo ou pelo webhook) ou recusada pela Uber (4xx, ver o catch).
        // Um despacho que caiu sem resposta repete a mesma chave, para não
        // chamar um segundo motoboy (e pagar duas vezes).
        const attempt = d.uberAttempts ?? 1;
        tx.update(orderRef, { 'delivery.dispatchLockAt': Date.now(), 'delivery.uberAttempts': attempt });
        return attempt;
      });
      if (!locked) {
        return NextResponse.json(
          { error: 'Este pedido já está sendo despachado. Atualize a página em instantes.' },
          { status: 409 },
        );
      }

      const itemsCents = order.items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
      const dropoffRules = uberDropoffRules(settings, itemsCents);
      let uberDelivery: Awaited<ReturnType<typeof uberCreateDelivery>>;
      try {
        uberDelivery = await uberCreateDelivery(
          {
            orderId: orderId,
            attempt: locked,
            pickupName: settings.storeName || 'Mikma Lençóis',
            pickupAddress,
            pickupPhoneNumber: toE164Phone(settings.storePhone || '47000000000'),
            dropoffName: customerName,
            dropoffAddress,
            dropoffPhoneNumber: customerPhone,
            manifestItems,
            // Valor dos itens (doc: manifest_total_value), sem frete nem desconto.
            manifestTotalValue: itemsCents,
            // Foto, assinatura e código na entrega, e o que fazer sem ninguém em
            // casa, conforme as configurações (Uber Direct, entrega).
            dropoffVerification: dropoffRules.verification,
            undeliverableAction: dropoffRules.undeliverableAction,
            dropoffNotes:
              `Pedido ${orderId.slice(-8).toUpperCase()} da ${settings.storeName || 'Mikma Lençóis'}.` +
              (addr.complement ? ` Complemento: ${addr.complement}.` : ''),
            // Usa a cotação FRESCA feita agora mesmo (linhas acima), não a do
            // checkout, essa já expirou. Garante que o valor cobrado é
            // exatamente o que acabamos de checar contra a margem tolerada.
            quoteId: freshQuoteId,
          },
          uberSandbox,
        );
      } catch (err) {
        // Recusa clara (4xx): nada foi criado, o próximo despacho usa chave
        // nova. Sem resposta ou 5xx: pode ter sido criada, repete a mesma.
        const recusa = uberCreateRejectedStatus(err);
        await orderRef
          .update({
            'delivery.dispatchLockAt': FieldValue.delete(),
            ...(recusa ? { 'delivery.uberAttempts': FieldValue.increment(1) } : {}),
          })
          .catch(() => {});
        console.error('[delivery] Uber recusou a corrida:', err);
        if (recusa === 409) {
          return NextResponse.json(
            {
              error:
                'A Uber diz que já existe uma corrida para este pedido. Confira no painel da Uber antes de chamar de novo.',
            },
            { status: 409 },
          );
        }
        return NextResponse.json(
          { error: `A Uber não aceitou a corrida agora: ${uberErrorMessage(err)}. Tente de novo em instantes.` },
          { status: 502 },
        );
      }

      if (uberDelivery.status === 'canceled' || uberDelivery.status === 'returned') {
        // Chave de uma corrida já cancelada (de antes de a tentativa passar a
        // avançar só no cancelamento): avança e pede para despachar de novo.
        await orderRef
          .update({ 'delivery.dispatchLockAt': FieldValue.delete(), 'delivery.uberAttempts': FieldValue.increment(1) })
          .catch(() => {});
        return NextResponse.json(
          { error: 'A corrida anterior deste pedido estava cancelada. Toque de novo para chamar o motoboy.' },
          { status: 409 },
        );
      }

      // Transação: o pedido pode ter sido cancelado durante a chamada à Uber
      // (2-10s). Antes o update cego trazia de volta um pedido cancelado,
      // com o estoque já devolvido e um motoboy a caminho.
      const uberOrderRef = adminDb.collection('orders').doc(orderId);
      const stillDispatchable = await adminDb.runTransaction(async tx => {
        const fresh = await tx.get(uberOrderRef);
        if (['paid', 'preparing'].includes(fresh.data()?.status)) return true;
        tx.update(uberOrderRef, { 'delivery.dispatchLockAt': FieldValue.delete() });
        return false;
      });
      if (!stillDispatchable) {
        try {
          await uberCancelDelivery(
            uberDelivery.deliveryId,
            'other',
            'Pedido cancelado durante o despacho',
            uberSandbox,
          );
        } catch (err) {
          console.error('[delivery] corrida Uber órfã não cancelada:', uberDelivery.deliveryId, err);
        }
        return NextResponse.json(
          { error: 'O pedido foi cancelado enquanto o motoboy era chamado. A corrida foi cancelada.' },
          { status: 409 },
        );
      }

      // Pedido e custo juntos: o custo fica fora do pedido, que o cliente lê.
      const shippedBatch = adminDb.batch();
      shippedBatch.set(custosRef(uberOrderRef), { shippingCostCents: uberDelivery.feeCents }, { merge: true });
      shippedBatch.update(uberOrderRef, {
        status: 'shipped',
        'delivery.carrier': 'uber_direct',
        'delivery.uberDirectDeliveryId': uberDelivery.deliveryId,
        'delivery.uberSandbox': uberSandbox,
        'delivery.trackingUrl': uberDelivery.trackingUrl,
        'delivery.trackingCode': null,
        'delivery.dispatchedAt': FieldValue.serverTimestamp(),
        'delivery.dispatchLockAt': FieldValue.delete(),
        // Código que o cliente fala para o entregador (null quando a corrida
        // não pede; se a Uber não devolveu ainda, a sincronização preenche).
        'delivery.pinRequired': dropoffRules.pin,
        'delivery.pin': uberDelivery.pincode ?? null,
        updatedAt: FieldValue.serverTimestamp(),
        // Custo e status da Uber ficam só no histórico da equipe.
        ...timelineNoPedido(shippedBatch, uberOrderRef, {
          status: 'shipped',
          at: new Date().toISOString(),
          note:
            overspendCents > marginCents
              ? `Despachado via Uber Direct · status: ${uberDelivery.status} · ATENÇÃO: custo ${formatCurrency(currentFeeCents)} acima do cotado no checkout (${formatCurrency(chargedCents)}), confirmado manualmente pelo vendedor (diferença ${formatCurrency(overspendCents)})`
              : `Despachado via Uber Direct · status: ${uberDelivery.status}`,
        }),
      });
      await shippedBatch.commit();

      // Registra o custo real no caixa de frete (best-effort, nunca trava o despacho já feito)
      try {
        await recordShippingSpent(uberDelivery.feeCents);
      } catch (err) {
        console.warn('[shipping-ledger] falha ao registrar gasto Uber do pedido %s:', orderId, err);
      }

      return NextResponse.json({
        carrier: 'uber_direct',
        deliveryId: uberDelivery.deliveryId,
        trackingUrl: uberDelivery.trackingUrl,
        feeCents: uberDelivery.feeCents,
        labelUrl: null,
      });
    }

    // ── Correios / Jadlog: despacho manual ──────────────────────────────────
    // A compra automática de etiqueta pelo Melhor Envio foi removida (exigia
    // saldo pré-pago na conta deles). Agora o lojista posta na agência e
    // informa o código de rastreio no painel, que usa
    // /api/orders/[id]/update-status pra marcar como despachado.
    return NextResponse.json(
      { error: 'Envios por Correios/Jadlog são despachados informando o código de rastreio no painel.' },
      { status: 400 },
    );
  } catch (err) {
    console.error('[delivery/dispatch]', err);
    return NextResponse.json({ error: 'Erro ao despachar o pedido. Tente novamente.' }, { status: 500 });
  }
}

/**
 * DELETE /api/delivery
 * Cancela uma entrega já despachada (Uber Direct é cancelado na Uber;
 * Correios/Jadlog manual só volta de status). Apenas seller/admin.
 *
 * Reverte o pedido para
 * 'preparing' (volta pra fila de despacho) e limpa os dados de
 * entrega, deixando o seller livre para redespachar com outro
 * carrier ou corrigir o que precisar.
 */
export async function DELETE(req: NextRequest) {
  try {
    const decoded = await requireStaff(req);
    if (decoded instanceof NextResponse) return decoded;

    const ip = getClientIp(req);
    const rlKey = `delivery-cancel:${ip}`;
    if (!(await rateLimit(rlKey, 30, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(rlKey));

    const parsedBody = await validateBody(req, cancelDeliverySchema);
    if (!parsedBody.ok) return parsedBody.response;
    const { orderId, reason } = parsedBody.data;

    const orderSnap = await adminDb.collection('orders').doc(orderId).get();
    if (!orderSnap.exists) return NextResponse.json({ error: 'Pedido não encontrado' }, { status: 404 });

    const order = { id: orderSnap.id, ...orderSnap.data() } as Order;

    if (order.status !== 'shipped') {
      return NextResponse.json(
        {
          error:
            'Só dá para cancelar a entrega de um pedido que já saiu para entrega. Atualize a página para ver em que pé ele está.',
        },
        { status: 409 },
      );
    }

    const uberDirectDeliveryId = order.delivery?.uberDirectDeliveryId;
    // Usa o ambiente em que a entrega foi DE FATO criada, não as settings
    // atuais, que podem ter sido trocadas no painel entre o despacho e agora.
    const uberSandboxAtDispatch = !!order.delivery?.uberSandbox;

    // ── Uber Direct ────────────────────────────────────────────────────────────────────────────
    if (uberDirectDeliveryId) {
      try {
        await uberCancelDelivery(uberDirectDeliveryId, 'customer_called_to_cancel', undefined, uberSandboxAtDispatch);
      } catch (err) {
        console.error('[delivery/cancel] uberCancelDelivery falhou:', err);
        return NextResponse.json(
          {
            error:
              'Não foi possível cancelar a entrega no Uber Direct. Verifique o status no painel do Uber antes de tentar novamente.',
          },
          { status: 502 },
        );
      }
    }

    // Correios/Jadlog (despacho manual) e retirada não têm nada a cancelar
    // fora daqui: só volta o pedido pra fila de despacho.

    const quem = await staffName(decoded);
    const cancelRef = adminDb.collection('orders').doc(orderId);
    // Relê na transação: a Uber pode ter marcado "entregue" (ou o cliente
    // confirmado) enquanto a corrida era cancelada, e o pedido entregue
    // voltava para "preparando".
    const voltou = await adminDb.runTransaction(async tx => {
      const atual = (await tx.get(cancelRef)).data();
      const evento = {
        status: 'delivery_cancelled',
        at: new Date().toISOString(),
        note: `Entrega cancelada por ${quem} · Motivo: ${reason}`,
      };
      // O aviso de cancelamento da Uber chegou primeiro e já devolveu o
      // pedido para a fila: só registra quem cancelou.
      if (uberDirectDeliveryId && atual?.status === 'preparing' && !atual.delivery?.uberDirectDeliveryId) {
        tx.update(cancelRef, { updatedAt: FieldValue.serverTimestamp(), ...timelineNoPedido(tx, cancelRef, evento) });
        return true;
      }
      if (atual?.status !== 'shipped') return false;
      // Mesma corrida ainda no pedido: o webhook do cancelamento não chegou
      // antes e a chave do próximo despacho ainda não avançou.
      const mesmaCorrida = !!uberDirectDeliveryId && atual.delivery?.uberDirectDeliveryId === uberDirectDeliveryId;
      tx.update(cancelRef, {
        status: 'preparing',
        // Volta pra transportadora que o cliente escolheu. Antes ficava null e
        // o novo despacho saía sem nome de transportadora nem link de rastreio
        // (e-mail, página do pedido) e fora do caixa de frete.
        'delivery.carrier':
          (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier ?? null,
        'delivery.trackingCode': null,
        'delivery.melhorEnvioOrderId': null,
        'delivery.uberDirectDeliveryId': null,
        // Próximo despacho pela Uber usa uma chave nova (a mesma devolveria a corrida cancelada).
        ...(mesmaCorrida ? { 'delivery.uberAttempts': FieldValue.increment(1) } : {}),
        'delivery.labelUrl': null,
        // Entregador, mapa, código e último status da corrida cancelada: se
        // ficassem, o "a caminho da loja" da próxima corrida era descartado
        // como repetido e o mapa mostrava o motoboy antigo.
        ...limparCorridaUber(),
        updatedAt: FieldValue.serverTimestamp(),
        // Quem cancelou e o motivo ficam só no histórico da equipe.
        ...timelineNoPedido(tx, cancelRef, evento),
      });
      return true;
    });
    if (!voltou) {
      return NextResponse.json(
        { error: 'O pedido mudou enquanto a entrega era cancelada. Atualize a página.' },
        { status: 409 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[delivery/cancel]', err);
    return NextResponse.json({ error: 'Erro ao cancelar a entrega. Tente novamente.' }, { status: 500 });
  }
}
