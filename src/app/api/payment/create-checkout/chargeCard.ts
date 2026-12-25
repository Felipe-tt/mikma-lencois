import * as Sentry from '@sentry/nextjs';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { confirmOrderPaid } from '@/lib/orders/confirmPayment';
import type { Payer } from '@/lib/orders/payer';
import { recordCardDecline } from '@/lib/orders/risk';
import { createCardCharge } from '@/lib/payments/abacatepayApi';
import { noteCardProcessing } from '@/lib/payments/repository.server';
import { notifyCardSaved } from '@/lib/payments/savedCardAlert';
import {
  deleteSavedCard,
  saveCardFromCharge,
  touchSavedCard,
  unlockSavedCard,
  type CardEnv,
} from '@/lib/payments/savedCards';
import { providerErrorBody } from '@/lib/platform/sentryPrivacy';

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

export async function chargeCardOnSite(input: {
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
  /** Do cadastro (accountPayer), já só com dígitos no CPF e no celular. */
  customer: Payer;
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
      await noteCardProcessing(orderId, new Date().toISOString()).catch(() => {});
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
