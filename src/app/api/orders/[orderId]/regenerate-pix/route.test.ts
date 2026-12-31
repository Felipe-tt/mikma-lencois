import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/lib/platform/rateLimit';
import { TOKENS, apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const getPauseNoticeNow = vi.fn(async (): Promise<string | null> => null);
const settings = { maxReservedUnitsPerCustomer: 30 };
vi.mock('@/lib/settings/settings', () => ({ getPauseNoticeNow, getSettings: async () => settings }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {} }));
const { POST } = await import('./route');

const regen = (token: string | null = 'cliente', orderId = 'pedido1') =>
  POST(apiReq(`/api/orders/${orderId}/regenerate-pix`, { token }), { params: Promise.resolve({ orderId }) });

const fetchMock = vi.fn(async (..._a: unknown[]) =>
  Response.json({
    data: {
      id: 'pix_novo',
      brCode: '000201-novo',
      brCodeBase64: 'data:image/png;base64,BBB',
      expiresAt: '2026-12-17T12:15:00Z',
    },
  }),
);

const ITEMS = [{ productId: 'prod1', sku: 'prod1_casal', quantity: 2 }];
const order = (extra: Record<string, unknown> = {}) => ({
  userId: 'cliente1',
  status: 'pending_payment',
  totalCents: 27000,
  items: ITEMS,
  createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
  payment: {
    method: 'pix',
    txId: 'pix_velho',
    pixCopyPaste: '000201-velho',
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  },
  ...extra,
});

describe('POST /api/orders/[orderId]/regenerate-pix', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
    getPauseNoticeNow.mockResolvedValue(null);
    settings.maxReservedUnitsPerCustomer = 30;
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ABACATEPAY_API_KEY', 'chave-producao');
    seed('orders/pedido1', order());
    seed('inventory/prod1_casal', { quantity: 5, reserved: 2 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sem login: 401', async () => {
    expect((await regen(null)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pagamento atrasado esperando a loja: não gera outro PIX', async () => {
    seed(
      'orders/pedido1',
      order({
        status: 'payment_expired',
        payment: { method: 'pix', txId: 'pix_velho', lateCaptureTxId: 'pix_velho', refundStatus: 'pending' },
      }),
    );
    const res = await regen();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/não precisa pagar de novo/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login sem a checagem do site: 403 login_check', async () => {
    TOKENS['sem-ticket'] = {
      uid: 'cliente1',
      email: 'maria@example.com',
      auth_time: Math.floor(Date.now() / 1000),
      firebase: { sign_in_provider: 'password' },
    };
    const res = await regen('sem-ticket');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('login_check');
    delete TOKENS['sem-ticket'];
  });

  it('pedido de outra pessoa: 403 sem gerar cobrança', async () => {
    expect((await regen('outro')).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido que não existe: 404', async () => {
    expect((await regen('cliente', 'naoexiste')).status).toBe(404);
  });

  it('acima do limite: 429', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await regen()).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido já pago ou cancelado: 400', async () => {
    for (const status of ['paid', 'cancelled', 'shipped']) {
      seed('orders/pedido1', order({ status }));
      expect((await regen()).status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido de cartão: 400', async () => {
    seed('orders/pedido1', order({ payment: { method: 'card' } }));
    expect((await regen()).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('PIX atual ainda vale: devolve o mesmo, sem outro QR para pagar duas vezes', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    seed(
      'orders/pedido1',
      order({ payment: { method: 'pix', txId: 'pix_velho', pixCopyPaste: '000201-velho', expiresAt } }),
    );
    const res = await regen();
    expect(await res.json()).toMatchObject({ txId: 'pix_velho', copyPaste: '000201-velho', expiresAt });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('vendas pausadas: 503', async () => {
    getPauseNoticeNow.mockResolvedValue('Voltamos segunda.');
    expect((await regen()).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pedido com mais de 48h: 400', async () => {
    seed('orders/pedido1', order({ createdAt: new Date(Date.now() - 49 * 3600_000).toISOString() }));
    expect((await regen()).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('PIX vencido: gera outro com o valor do pedido e não reserva de novo', async () => {
    const res = await regen();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ txId: 'pix_novo', copyPaste: '000201-novo', totalCents: 27000 });
    const payload = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(payload.data).toMatchObject({ amount: 27000, externalId: 'pedido1' });
    expect(read('orders/pedido1')).toMatchObject({
      status: 'pending_payment',
      payment: { txId: 'pix_novo', pixCopyPaste: '000201-novo' },
    });
    expect(read('inventory/prod1_casal')?.reserved).toBe(2);
  });

  it('pedido expirado: reserva o estoque de novo', async () => {
    seed('orders/pedido1', order({ status: 'payment_expired' }));
    seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
    expect((await regen()).status).toBe(200);
    expect(read('orders/pedido1')?.status).toBe('pending_payment');
    expect(read('inventory/prod1_casal')?.reserved).toBe(2);
  });

  it('pedido expirado com o teto de pendentes cheio: 409 sem cobrar nem reservar', async () => {
    seed('orders/pedido1', order({ status: 'payment_expired' }));
    for (const id of ['p2', 'p3', 'p4']) seed(`orders/${id}`, order({ status: 'pending_payment' }));
    const res = await regen();
    expect(res.status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(read('orders/pedido1')?.status).toBe('payment_expired');
    expect(read('inventory/prod1_casal')?.reserved).toBe(2);
  });

  it('pedido expirado sem estoque: 409 sem cobrar', async () => {
    seed('orders/pedido1', order({ status: 'payment_expired' }));
    seed('inventory/prod1_casal', { quantity: 3, reserved: 2 });
    expect((await regen()).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pago pelo QR antigo enquanto gerava o novo: 409 e o pedido continua pago', async () => {
    fetchMock.mockImplementationOnce(async () => {
      seed('orders/pedido1', order({ status: 'paid' }));
      return Response.json({ data: { id: 'pix_novo', brCode: '000201-novo' } });
    });
    expect((await regen()).status).toBe(409);
    expect(read('orders/pedido1')).toMatchObject({ status: 'paid', payment: { txId: 'pix_velho' } });
  });

  it('AbacatePay recusa: 502 e o pedido fica como estava', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response('{"error":"x"}', { status: 422 }));
    expect((await regen()).status).toBe(502);
    expect(read('orders/pedido1')?.payment).toMatchObject({ txId: 'pix_velho' });
  });

  it('pedido de teste usa a chave de teste', async () => {
    vi.stubEnv('ABACATEPAY_SANDBOX_API_KEY', 'chave-teste');
    seed('orders/pedido1', order({ payment: { method: 'pix', abacateSandbox: true } }));
    expect((await regen()).status).toBe(200);
    expect(((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>).Authorization).toBe(
      'Bearer chave-teste',
    );
  });
  describe('teto de peças em pedidos não pagos', () => {
    const pendingOrder = (userId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
      userId,
      status: 'pending_payment',
      items: [{ productId: 'prod2', sku: 'prod2_casal', quantity }],
      ...extra,
    });

    it('reativar pedido vencido que passaria do teto: 409 sem cobrar nem reservar', async () => {
      seed('orders/pedido1', order({ status: 'payment_expired' }));
      seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
      seed('orders/outro', pendingOrder('cliente1', 29));
      const res = await regen();
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.code).toBe('RESERVED_UNITS_LIMIT');
      expect(body.error).toContain('até 30 peças');
      expect(body.error).toContain('29 peças em pedidos não pagos');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(read('inventory/prod1_casal')?.reserved).toBe(0);
      expect(read('orders/pedido1')?.status).toBe('payment_expired');
    });

    it('conta outra conta com o mesmo CPF (cpfHash do pedido)', async () => {
      seed('orders/pedido1', order({ status: 'payment_expired', cpfHash: 'h1' }));
      seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
      seed('orders/daOutraConta', pendingOrder('cliente9', 29, { cpfHash: 'h1' }));
      expect((await regen()).status).toBe(409);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('teto maior no painel deixa reativar; pedido cancelado não conta', async () => {
      seed('orders/pedido1', order({ status: 'payment_expired' }));
      seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
      seed('orders/outro', pendingOrder('cliente1', 29));
      seed('orders/velho', pendingOrder('cliente1', 40, { status: 'cancelled' }));
      settings.maxReservedUnitsPerCustomer = 31;
      expect((await regen()).status).toBe(200);
      expect(read('inventory/prod1_casal')?.reserved).toBe(2);
    });

    it('pedido criado enquanto o PIX era gerado: a transação confere de novo e recusa', async () => {
      seed('orders/pedido1', order({ status: 'payment_expired' }));
      seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
      fetchMock.mockImplementationOnce(async () => {
        seed('orders/novo', pendingOrder('cliente1', 29));
        return Response.json({ data: { id: 'pix_novo', brCode: '000201-novo' } });
      });
      const res = await regen();
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('RESERVED_UNITS_LIMIT');
      expect(read('inventory/prod1_casal')?.reserved).toBe(0);
      expect(read('orders/pedido1')?.status).toBe('payment_expired');
    });

    it('PIX vencido de pedido ainda pendente não reserva de novo: não passa pelo teto', async () => {
      seed('orders/outro', pendingOrder('cliente1', 29));
      expect((await regen()).status).toBe(200);
    });
  });
});
