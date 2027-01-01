import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/lib/platform/rateLimit';
import { TOKENS, apiReq, paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const pausedNotice = vi.fn((): string | null => null);
vi.mock('@/lib/settings/settings', async () => {
  const { STORE_DEFAULTS } =
    await vi.importActual<typeof import('@/lib/settings/storeSettings')>('@/lib/settings/storeSettings');
  // Sem desconto PIX: o total é produtos + frete.
  return {
    getSettingsNow: async () => ({
      settings: { ...STORE_DEFAULTS, pixDiscountThresholdCents: 0 },
      pausedNotice: pausedNotice(),
    }),
  };
});
vi.mock('@/lib/shipping/shippingPricing', async () => ({
  ...(await vi.importActual<object>('@/lib/shipping/shippingPricing')),
  computeShippingOptions: vi.fn(async () => ({
    options: [{ carrier: 'correios_pac', label: 'PAC', priceCents: 2000, estimatedDays: 6, available: true }],
    uberSandbox: false,
  })),
}));
vi.mock('@/lib/shipping/shippingLedger', () => ({ getShippingLedgerBalanceCents: async () => 0 }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: vi.fn(async () => {}) }));
vi.mock('@/lib/orders/gatewayFeeWatch', () => ({ watchPixFee: vi.fn(async () => {}) }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email/send', () => ({ sendEmail, emailEnabled: () => true }));
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {}, revalidateOrderStock: () => {} }));
const { POST } = await import('./route');

const ADDRESS = {
  cep: '01310-100',
  street: 'Av. Paulista',
  number: '1000',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};
const BODY = { address: ADDRESS, shipping: { carrier: 'correios_pac' } };

const createPix = (token: string | null = 'cliente', body: unknown = BODY) =>
  POST(apiReq('/api/payment/create-pix', { token, body }));

let pixCount = 0;
const fetchMock = vi.fn(async (..._a: unknown[]) => {
  pixCount++;
  return Response.json({
    data: {
      id: `pix_char_${pixCount}`,
      brCode: `000201-copia-${pixCount}`,
      brCodeBase64: 'data:image/png;base64,AAA',
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    },
  });
});
const orders = () => paths('orders/').filter(p => p.split('/').length === 2);

describe('POST /api/payment/create-pix', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    pixCount = 0;
    pausedNotice.mockReturnValue(null);
    vi.mocked(rateLimit).mockResolvedValue(true);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ABACATEPAY_API_KEY', 'chave-producao');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    seed('users/cliente1', {
      name: 'Maria Silva Souza',
      email: 'maria@example.com',
      cpf: '52998224725',
      phone: '11987654321',
    });
    seed('carts/cliente1', { items: [{ sku: 'prod1_casal', productId: 'prod1', quantity: 1 }] });
    seed('products/prod1', {
      name: 'Jogo de Cama Casal',
      price: 25000,
      active: true,
      category: 'lencol',
      variants: [{ id: 'casal', size: 'casal', color: '#fff', fabric: 'percal' }],
    });
    seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('sem login: 401 e nada de cobrança', async () => {
    expect((await createPix(null)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login com senha que não passou pela checagem do site: 403 login_check', async () => {
    TOKENS['sem-ticket'] = {
      uid: 'cliente1',
      email: 'maria@example.com',
      auth_time: Math.floor(Date.now() / 1000),
      firebase: { sign_in_provider: 'password' },
    };
    const res = await createPix('sem-ticket');
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('login_check');
    expect(fetchMock).not.toHaveBeenCalled();
    delete TOKENS['sem-ticket'];
  });

  it('acima do limite: 429 sem criar pedido', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await createPix()).status).toBe(429);
    expect(orders()).toEqual([]);
  });

  it('corpo inválido (CEP errado): 400', async () => {
    expect((await createPix('cliente', { ...BODY, address: { ...ADDRESS, cep: '123' } })).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('frete que não está na cotação do servidor: 400', async () => {
    expect(
      (await createPix('cliente', { ...BODY, shipping: { carrier: 'gratis_inventado', priceCents: 0 } })).status,
    ).toBe(400);
    expect(orders()).toEqual([]);
  });

  it('carrinho vazio: 400', async () => {
    seed('carts/cliente1', { items: [] });
    expect((await createPix()).status).toBe(400);
  });

  it('vendas pausadas: 503', async () => {
    pausedNotice.mockReturnValue('Voltamos segunda.');
    expect((await createPix()).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cria o pedido com o total do servidor, reserva o estoque e manda o PIX', async () => {
    const res = await createPix();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ txId: 'pix_char_1', copyPaste: '000201-copia-1', totalCents: 27000 });
    const order = read(`orders/${json.orderId}`)!;
    expect(order).toMatchObject({
      userId: 'cliente1',
      status: 'pending_payment',
      totalCents: 27000,
      payment: { method: 'pix', txId: 'pix_char_1' },
    });
    expect(read('inventory/prod1_casal')?.reserved).toBe(1);
    const payload = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(payload.data).toMatchObject({ amount: 27000, externalId: json.orderId, customer: { taxId: '52998224725' } });
  });

  it('total maior do que a tela mostrou: não cobra e diz o valor novo; confirmado, cobra', async () => {
    const res = await createPix('cliente', { ...BODY, expectedTotalCents: 24500 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'AMOUNT_CHANGED', totalCents: 27000 });
    expect(orders()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await createPix('cliente', { ...BODY, expectedTotalCents: 27000 })).status).toBe(200);
  });

  it('cupom vencido no meio da compra: a recusa diz o motivo', async () => {
    seed('coupons/NATAL10', {
      code: 'NATAL10',
      type: 'percent',
      value: 10,
      minOrderCents: 0,
      maxUses: 10,
      usedCount: 0,
      active: true,
      expiresAt: '2020-01-01T00:00:00Z',
    });
    seed('carts/cliente1', {
      items: [{ sku: 'prod1_casal', productId: 'prod1', quantity: 1 }],
      couponCode: 'NATAL10',
    });
    const res = await createPix('cliente', { ...BODY, expectedTotalCents: 24500 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/^Cupom expirado\. O total agora é R\$\s270,00/);
  });

  it('total menor do que a tela mostrou: segue', async () => {
    expect((await createPix('cliente', { ...BODY, expectedTotalCents: 30000 })).status).toBe(200);
  });

  it('clique duplo: o segundo devolve o mesmo PIX, sem outra cobrança nem outra reserva', async () => {
    const first = await (await createPix()).json();
    const second = await (await createPix()).json();
    expect(second.orderId).toBe(first.orderId);
    expect(second.copyPaste).toBe(first.copyPaste);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(orders()).toHaveLength(1);
    expect(read('inventory/prod1_casal')?.reserved).toBe(1);
  });

  it('carrinho mudou entre os cliques: não reaproveita o PIX de valor antigo', async () => {
    const first = await (await createPix()).json();
    seed('products/prod1', {
      name: 'Jogo de Cama Casal',
      price: 26000,
      active: true,
      category: 'lencol',
      variants: [{ id: 'casal', size: 'casal', color: '#fff', fabric: 'percal' }],
    });
    const second = await (await createPix()).json();
    expect(second.orderId).not.toBe(first.orderId);
    expect(second.totalCents).toBe(28000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('cupom gasto pelo pedido que ficou sem resposta: repetir devolve o mesmo PIX com desconto', async () => {
    seed('coupons/UNICO', {
      code: 'UNICO',
      type: 'percent',
      value: 10,
      minOrderCents: 0,
      maxUses: 1,
      usedCount: 0,
      active: true,
    });
    seed('carts/cliente1', {
      items: [{ sku: 'prod1_casal', productId: 'prod1', quantity: 1 }],
      couponCode: 'UNICO',
    });
    const body = { ...BODY, expectedTotalCents: 24500 };
    const first = await (await createPix('cliente', body)).json();
    expect(first.totalCents).toBe(24500);
    const again = await createPix('cliente', body);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ orderId: first.orderId, totalCents: 24500 });
    expect(orders()).toHaveLength(1);
  });

  it('PIX aberto mais caro do que a tela mostrou: avisa o valor em vez de devolver calado', async () => {
    const first = await (await createPix()).json();
    const res = await createPix('cliente', { ...BODY, expectedTotalCents: 24500 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'AMOUNT_CHANGED', totalCents: 27000 });
    const again = await createPix('cliente', { ...BODY, expectedTotalCents: 27000 });
    expect((await again.json()).orderId).toBe(first.orderId);
  });

  it('mesma compra no cartão ainda com o banco: não gera PIX e diz qual é o pedido', async () => {
    const first = await (await createPix()).json();
    seed(`orders/${first.orderId}`, { ...read(`orders/${first.orderId}`), payment: { method: 'card', onSite: true } });
    fetchMock.mockClear();
    const res = await createPix();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'CARD_PENDING', orderId: first.orderId });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('teto de pedidos aguardando pagamento: 409 sem cobrar', async () => {
    for (const id of ['a', 'b', 'c']) {
      seed(`orders/${id}`, { userId: 'cliente1', status: 'pending_payment', payment: { method: 'card' } });
    }
    expect((await createPix()).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sem estoque: 409 sem cobrar', async () => {
    seed('inventory/prod1_casal', { quantity: 1, reserved: 1 });
    expect((await createPix()).status).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('AbacatePay recusa: 502, pedido desfeito e estoque devolvido', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"error":"invalid"}', { status: 422 }));
    expect((await createPix()).status).toBe(502);
    expect(orders()).toEqual([]);
    expect(read('inventory/prod1_casal')?.reserved).toBe(0);
  });

  it('AbacatePay responde sem o código PIX: 502 e pedido desfeito', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { id: 'pix_char_x' } }));
    expect((await createPix()).status).toBe(502);
    expect(orders()).toEqual([]);
    expect(read('inventory/prod1_casal')?.reserved).toBe(0);
  });

  it('e-mail de "aguardando PIX" só para conta com e-mail confirmado', async () => {
    await createPix();
    expect(sendEmail).not.toHaveBeenCalled();
    resetDb();
    seed('users/cliente1', { name: 'Maria Silva Souza', email: 'maria@example.com' });
    seed('carts/cliente1', { items: [{ sku: 'prod1_casal', productId: 'prod1', quantity: 1 }] });
    seed('products/prod1', {
      name: 'Jogo de Cama Casal',
      price: 25000,
      active: true,
      category: 'lencol',
      variants: [{ id: 'casal', size: 'casal', color: '#fff', fabric: 'percal' }],
    });
    seed('inventory/prod1_casal', { quantity: 5, reserved: 0 });
    TOKENS['confirmado'] = {
      uid: 'cliente1',
      email: 'maria@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'password' },
    };
    await createPix('confirmado');
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'maria@example.com' });
    delete TOKENS['confirmado'];
  });
});
