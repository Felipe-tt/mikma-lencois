import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
class InsufficientStockError extends Error {
  constructor(public readonly skus: string[]) {
    super('INSUFFICIENT_STOCK');
  }
}
const confirmOrderPaid = vi.fn(async (..._a: unknown[]) => true);
vi.mock('@/lib/orders/confirmPayment', () => ({ confirmOrderPaid, InsufficientStockError }));
const { POST } = await import('./route');

const markPaid = (body: unknown, token: string | null = 'vendedor') =>
  POST(apiReq('/api/orders/pedido1/mark-paid-manually', { token, body }), {
    params: Promise.resolve({ orderId: 'pedido1' }),
  });

describe('POST /api/orders/[orderId]/mark-paid-manually', () => {
  beforeEach(() => {
    resetDb();
    confirmOrderPaid.mockReset().mockResolvedValue(true);
    seed('orders/pedido1', { userId: 'cliente1', status: 'pending_payment' });
  });

  it('sem login: 401', async () => {
    expect((await markPaid({ note: 'Dinheiro' }, null)).status).toBe(401);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('cliente (nem o dono do pedido) não confirma pagamento: 403', async () => {
    expect((await markPaid({ note: 'Dinheiro' }, 'cliente')).status).toBe(403);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it('equipe sem a segunda etapa: 403', async () => {
    expect((await markPaid({ note: 'Dinheiro' }, 'vendedor-sem-2fa')).status).toBe(403);
    expect(confirmOrderPaid).not.toHaveBeenCalled();
  });

  it.each([[{}], [{ note: 'ab' }], [{ note: 'x'.repeat(301) }], [{ note: 'Dinheiro', force: 'sim' }], ['não é json']])(
    'sem descrição válida do pagamento: 400 (%j)',
    async body => {
      expect((await markPaid(body)).status).toBe(400);
      expect(confirmOrderPaid).not.toHaveBeenCalled();
    },
  );

  it('pedido inexistente: 404', async () => {
    resetDb();
    expect((await markPaid({ note: 'Dinheiro' })).status).toBe(404);
  });

  it.each(['paid', 'preparing', 'shipped', 'delivered', 'cancelled'])(
    'pedido %s não é confirmado de novo',
    async status => {
      seed('orders/pedido1', { userId: 'cliente1', status });
      expect((await markPaid({ note: 'Dinheiro' })).status).toBe(400);
      expect(confirmOrderPaid).not.toHaveBeenCalled();
    },
  );

  it('confirma pelo mesmo caminho do webhook, registrando quem e como', async () => {
    const res = await markPaid({ note: '  Dinheiro na retirada ' });
    expect(res.status).toBe(200);
    expect(confirmOrderPaid).toHaveBeenCalledWith(
      'pedido1',
      expect.stringMatching(/^manual:vendedor1:\d+$/),
      'Pago manualmente por fora · Dinheiro na retirada',
      { uid: 'vendedor1', note: 'Dinheiro na retirada', force: undefined },
    );
  });

  it('PIX vencido pode ser confirmado (pago por fora depois)', async () => {
    seed('orders/pedido1', { userId: 'cliente1', status: 'payment_expired' });
    expect((await markPaid({ note: 'Transferência', force: true })).status).toBe(200);
    expect(confirmOrderPaid.mock.calls[0][3]).toEqual({ uid: 'vendedor1', note: 'Transferência', force: true });
  });

  it('sem estoque livre: 409 com os SKUs', async () => {
    confirmOrderPaid.mockRejectedValue(new InsufficientStockError(['lencol1_casal']));
    const res = await markPaid({ note: 'Dinheiro' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK', skus: ['lencol1_casal'] });
  });

  it('corrida com o webhook (já confirmado): 409', async () => {
    confirmOrderPaid.mockResolvedValue(false);
    expect((await markPaid({ note: 'Dinheiro' })).status).toBe(409);
  });
});
