import { createHmac } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const confirmOrderPaid = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/confirmPayment', () => ({ confirmOrderPaid }));
const expirePixOrder = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/expirePixOrder', () => ({ expirePixOrder }));
type Verdict = { kind: 'paid' } | { kind: 'pending' } | { kind: 'rejected'; reason: string } | { kind: 'unavailable' };
const verifyChargePaid = vi.fn(async (..._a: unknown[]): Promise<Verdict> => ({ kind: 'paid' }));
vi.mock('@/lib/orders/verifyCharge', () => ({ verifyChargePaid }));
const notifyOrderRefunded = vi.fn(async (..._a: unknown[]) => {});
const notifyDuplicateRefunded = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/cancelledEmail', () => ({ notifyOrderRefunded, notifyDuplicateRefunded }));
const notifySeller = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller }));
const { POST } = await import('./route');

const SECRET = 'segredo-do-webhook';
process.env.ABACATEPAY_WEBHOOK_SECRET = SECRET;

/** Aviso assinado no Standard Webhooks (ou com a assinatura dada). */
function hook(body: unknown, { id = 'msg_1', signature }: { id?: string; signature?: string } = {}) {
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig =
    signature ?? createHmac('sha256', Buffer.from(SECRET, 'utf8')).update(`${id}.${ts}.${raw}`).digest('base64');
  return POST(
    new NextRequest('https://mikma.com.br/api/payment/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'webhook-id': id,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sig}`,
      },
      body: raw,
    }),
  );
}

const paidPix = { method: 'pix', txId: 'pix_abc', paidAt: '2026-12-01T10:00:00Z' };
const sellerNotes = () => paths('notifications/seller/items/');

describe('POST /api/payment/webhook', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    verifyChargePaid.mockResolvedValue({ kind: 'paid' });
    confirmOrderPaid.mockResolvedValue(undefined);
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'pending_payment',
      totalCents: 25990,
      payment: { method: 'pix', txId: 'pix_abc' },
    });
  });

  it('sem assinatura: 401 e nada muda', async () => {
    const res = await POST(
      new NextRequest('https://mikma.com.br/api/payment/webhook', {
        method: 'POST',
        body: JSON.stringify({
          event: 'transparent.completed',
          data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } },
        }),
      }),
    );
    expect(res.status).toBe(401);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('assinatura errada: 401', async () => {
    const res = await hook(
      { event: 'transparent.completed', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } },
      { signature: 'AAAA' },
    );
    expect(res.status).toBe(401);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('assinado mas fora do formato: 400', async () => {
    expect((await hook({ event: 'transparent.completed', data: {} })).status).toBe(400);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('PIX pago: confirma o pedido com o valor do aviso', async () => {
    const res = await hook({
      event: 'transparent.completed',
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1', paidAmount: 25990 } },
    });
    expect(res.status).toBe(200);
    expect(verifyChargePaid).toHaveBeenCalledWith('pix_abc', 'pedido1', false);
    expect(confirmOrderPaid).toHaveBeenCalledTimes(1);
    expect(confirmOrderPaid.mock.calls[0][0]).toBe('pedido1');
    expect(confirmOrderPaid.mock.calls[0][4]).toBe(25990);
  });

  it('mesma entrega repetida: processa uma vez só', async () => {
    const body = { event: 'transparent.completed', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } };
    expect((await hook(body, { id: 'msg_rep' })).status).toBe(200);
    const again = await hook(body, { id: 'msg_rep' });
    expect(await again.json()).toMatchObject({ duplicate: true });
    expect(confirmOrderPaid).toHaveBeenCalledTimes(1);
  });

  it('cartão no site: o pedido vem em metadata.orderId', async () => {
    await hook({
      event: 'transparent.completed',
      data: { transparent: { id: 'card_1', metadata: { orderId: 'pedido1' } } },
    });
    expect(confirmOrderPaid.mock.calls[0][0]).toBe('pedido1');
  });

  it('aviso de teste para pedido de produção: ignora e avisa a equipe', async () => {
    const res = await hook({
      event: 'transparent.completed',
      devMode: true,
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } },
    });
    expect(await res.json()).toMatchObject({ ignored: true });
    expect(confirmOrderPaid).not.toHaveBeenCalled();
    expect(sellerNotes()).toHaveLength(1);
  });

  it('cobrança que a AbacatePay não dá como paga: não confirma', async () => {
    verifyChargePaid.mockResolvedValue({ kind: 'rejected', reason: 'valor diferente' });
    const res = await hook({
      event: 'transparent.completed',
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } },
    });
    expect(await res.json()).toMatchObject({ ignored: true });
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('cobrança ainda pendente na consulta: 503 para reenviar, sem marcar a entrega', async () => {
    verifyChargePaid.mockResolvedValue({ kind: 'pending' });
    const body = { event: 'transparent.completed', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } };
    expect((await hook(body, { id: 'msg_p' })).status).toBe(503);
    expect(read('webhook_deliveries/msg_p')).toBeUndefined();
    verifyChargePaid.mockResolvedValue({ kind: 'paid' });
    expect((await hook(body, { id: 'msg_p' })).status).toBe(200);
    expect(confirmOrderPaid).toHaveBeenCalledTimes(1);
  });

  it('falha ao confirmar: 500 (a AbacatePay reenvia) e a entrega não fica marcada', async () => {
    confirmOrderPaid.mockRejectedValue(new Error('contention'));
    expect(
      (
        await hook(
          { event: 'transparent.completed', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } },
          { id: 'msg_f' },
        )
      ).status,
    ).toBe(500);
    expect(read('webhook_deliveries/msg_f')).toBeUndefined();
  });

  it('pedido que não existe: 200 sem confirmar, e a loja fica sabendo', async () => {
    expect(
      (await hook({ event: 'transparent.completed', data: { transparent: { id: 'pix_x', externalId: 'naoexiste' } } }))
        .status,
    ).toBe(200);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
    const notes = paths('notifications/seller/items/').map(p => read(p)?.message);
    expect(notes).toEqual([expect.stringContaining('não existe mais na loja')]);
  });

  it('PIX pago sem o id da cobrança: 200 ignorado, sem 500 nem reenvio eterno', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await hook(
      { event: 'transparent.completed', data: { transparent: { externalId: 'pedido1' } } },
      { id: 'msg_semid' },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ignored: true });
    expect(verifyChargePaid).not.toHaveBeenCalled();
    expect(confirmOrderPaid).not.toHaveBeenCalled();
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
  });

  it('estorno feito na AbacatePay com o pedido ativo: registra, avisa cliente e equipe', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', totalCents: 25990, payment: paidPix });
    const res = await hook({
      event: 'transparent.refunded',
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1' }, reason: 'Pedido do cliente' },
    });
    expect(res.status).toBe(200);
    expect(read('orders/pedido1')?.payment).toMatchObject({
      refundStatus: 'done',
      refundedBy: 'abacatepay',
      refundChargeId: 'pix_abc',
    });
    expect(notifyOrderRefunded).toHaveBeenCalledTimes(1);
    expect(notifySeller).toHaveBeenCalledTimes(1);
    // Segundo aviso (outra entrega) não repete o e-mail.
    await hook(
      { event: 'transparent.refunded', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } },
      { id: 'msg_2' },
    );
    expect(notifyOrderRefunded).toHaveBeenCalledTimes(1);
  });

  it('estorno da cobrança em dobro: o pedido continua pago', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'paid',
      totalCents: 25990,
      payment: { ...paidPix, duplicateTxIds: ['pix_dup'] },
    });
    await hook({ event: 'transparent.refunded', data: { transparent: { id: 'pix_dup', externalId: 'pedido1' } } });
    const payment = read('orders/pedido1')?.payment as Record<string, unknown>;
    expect(payment.refundStatus).toBeUndefined();
    expect(payment.duplicateRefundedTxIds).toEqual(['pix_dup']);
    expect(notifyDuplicateRefunded).toHaveBeenCalledTimes(1);
    expect(notifyOrderRefunded).not.toHaveBeenCalled();
  });

  it('contestação perdida: marca o estorno como feito', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', totalCents: 25990, payment: paidPix });
    await hook({
      event: 'transparent.lost',
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'PAID' } },
    });
    expect(read('orders/pedido1')?.payment).toMatchObject({
      refundStatus: 'done',
      refundedBy: 'contestacao',
      dispute: { state: 'lost' },
    });
  });

  it('contestação aberta repetida: um aviso só', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', totalCents: 25990, payment: paidPix });
    const body = {
      event: 'transparent.disputed',
      data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'UNDER_DISPUTE' } },
    };
    await hook(body, { id: 'd1' });
    await hook(body, { id: 'd2' });
    expect(read('orders/pedido1')?.payment).toMatchObject({ dispute: { state: 'open' } });
    expect(notifySeller).toHaveBeenCalledTimes(1);
  });

  it('contestação com status desconhecido: fica aberta, nunca "a favor da loja"', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'paid', totalCents: 25990, payment: paidPix });
    await hook({ event: 'transparent.disputed', data: { transparent: { id: 'pix_abc', externalId: 'pedido1' } } });
    expect(read('orders/pedido1')?.payment).toMatchObject({ dispute: { state: 'open' } });
    const notes = sellerNotes().map(p => String(read(p)?.message));
    expect(notes.some(m => m.includes('Não envie'))).toBe(true);
  });

  it('contestação perdida não volta atrás com aviso atrasado ou repetido', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'shipped', totalCents: 25990, payment: paidPix });
    await hook(
      {
        event: 'transparent.lost',
        data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'REFUNDED' } },
      },
      { id: 'l1' },
    );
    await hook(
      {
        event: 'transparent.disputed',
        data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'PAID' } },
      },
      { id: 'w1' },
    );
    await hook(
      {
        event: 'transparent.disputed',
        data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'UNDER_DISPUTE' } },
      },
      { id: 'o1' },
    );
    expect(read('orders/pedido1')?.payment).toMatchObject({ refundStatus: 'done', dispute: { state: 'lost' } });
    expect(notifySeller).toHaveBeenCalledTimes(1);
  });

  it('perdida na cobrança em dobro não trava a contestação da cobrança do pedido', async () => {
    seed('orders/pedido1', {
      userId: 'cliente1',
      status: 'paid',
      totalCents: 25990,
      payment: { ...paidPix, duplicateTxIds: ['pix_dup'] },
    });
    await hook(
      { event: 'transparent.lost', data: { transparent: { id: 'pix_dup', externalId: 'pedido1' } } },
      { id: 'l1' },
    );
    await hook(
      {
        event: 'transparent.disputed',
        data: { transparent: { id: 'pix_abc', externalId: 'pedido1', status: 'UNDER_DISPUTE' } },
      },
      { id: 'o1' },
    );
    expect(read('orders/pedido1')?.payment).toMatchObject({ dispute: { state: 'open' } });
  });
});
