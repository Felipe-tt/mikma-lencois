import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cardInstallmentTotalCents } from '@/lib/payments/orderPricing';
import { rateLimit } from '@/lib/platform/rateLimit';
import { STORE_DEFAULTS } from '@/lib/settings/storeSettings';
import { apiReq, paths, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock('@/lib/settings/settings', async () => {
  const { STORE_DEFAULTS } =
    await vi.importActual<typeof import('@/lib/settings/storeSettings')>('@/lib/settings/storeSettings');
  return { getSettingsNow: async () => ({ settings: STORE_DEFAULTS, pausedNotice: null }) };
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
vi.mock('@/lib/inventory/revalidateStock', () => ({ revalidateStock: () => {}, revalidateOrderStock: () => {} }));
const confirmOrderPaid = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/confirmPayment', () => ({ confirmOrderPaid }));
const recordCardDecline = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/risk', () => ({ recordCardDecline }));
vi.mock('@/lib/payments/savedCardAlert', () => ({ notifyCardSaved: vi.fn(async () => {}) }));
type Charge = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string };
const createCardCharge = vi.fn(async (..._a: unknown[]): Promise<Charge> => ({
  ok: true,
  data: { id: 'char_card_1', status: 'APPROVED', lastFour: '4242' },
}));
const checkPixStatus = vi.fn(async (..._a: unknown[]): Promise<unknown> => ({ ok: false, status: 500 }));
vi.mock('@/lib/payments/abacatepayApi', async () => ({
  ...(await vi.importActual<object>('@/lib/payments/abacatepayApi')),
  createCardCharge,
  checkPixStatus,
}));
const { POST } = await import('./route');

const ADDRESS = {
  cep: '01310-100',
  street: 'Av. Paulista',
  number: '1000',
  neighborhood: 'Bela Vista',
  city: 'São Paulo',
  state: 'SP',
};
const HOSTED = { address: ADDRESS, shipping: { carrier: 'correios_pac' }, installments: 1 };
// Produto R$ 250 + frete R$ 20, à vista no cartão.
const TOTAL = cardInstallmentTotalCents(
  { productsCents: 25000, couponDiscountCents: 0, shippingCents: 2000 },
  1,
  STORE_DEFAULTS,
);
const CUSTOMER = { name: 'Maria Silva Souza', taxId: '529.982.247-25', cellphone: '11987654321' };
const ON_SITE = { ...HOSTED, cardToken: 'ctok_abcdef123456', expectedTotalCents: TOTAL, customer: CUSTOMER };

const checkout = (body: unknown = HOSTED, token: string | null = 'cliente') =>
  POST(apiReq('/api/payment/create-checkout', { token, body }));

const defaultFetch = async (url: unknown, ..._a: unknown[]) => {
  const u = String(url);
  if (u.endsWith('/products/create')) return Response.json({ data: { id: 'prod_abacate_1' } });
  if (u.endsWith('/customers/create')) return Response.json({ data: { id: 'cust_1' } });
  if (u.endsWith('/checkouts/create')) {
    return Response.json({ data: { id: 'bill_1', url: 'https://pay.example.com/bill_1' } });
  }
  return Response.json({ data: {} });
};
const fetchMock = vi.fn(defaultFetch);
const calls = (suffix: string) => fetchMock.mock.calls.filter(c => String(c[0]).endsWith(suffix));
const orders = () => paths('orders/').filter(p => p.split('/').length === 2);

describe('POST /api/payment/create-checkout', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
    createCardCharge.mockResolvedValue({ ok: true, data: { id: 'char_card_1', status: 'APPROVED', lastFour: '4242' } });
    fetchMock.mockImplementation(defaultFetch);
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('ABACATEPAY_API_KEY', 'chave-producao');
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

  it('sem login: 401', async () => {
    expect((await checkout(HOSTED, null)).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('acima do limite: 429 sem criar pedido', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await checkout()).status).toBe(429);
    expect(orders()).toEqual([]);
  });

  it('cartão no site sem o total esperado: 400', async () => {
    const { expectedTotalCents: _t, ...semTotal } = ON_SITE;
    expect((await checkout(semTotal)).status).toBe(400);
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('abaixo do mínimo do cartão: 422', async () => {
    seed('products/prod1', {
      name: 'Fronha',
      price: 3000,
      active: true,
      category: 'fronha',
      variants: [{ id: 'casal', size: 'casal', color: '#fff', fabric: 'percal' }],
    });
    expect((await checkout()).status).toBe(422);
    expect(orders()).toEqual([]);
  });

  it('mais parcelas do que o valor permite: 422', async () => {
    expect((await checkout({ ...HOSTED, installments: 8 })).status).toBe(422);
  });

  it('valor mudou desde que a página gerou o token: 409 AMOUNT_CHANGED, sem pedido nem cobrança', async () => {
    const res = await checkout({ ...ON_SITE, expectedTotalCents: TOTAL - 500 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'AMOUNT_CHANGED', totalCents: TOTAL });
    expect(orders()).toEqual([]);
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('CPF do token diferente do cadastro: 409 CPF_MISMATCH, sem pedido nem cobrança', async () => {
    const res = await checkout({ ...ON_SITE, customer: { ...CUSTOMER, taxId: '111.444.777-35' } });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CPF_MISMATCH');
    expect(orders()).toEqual([]);
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('cadastro sem celular: 400 PROFILE_INCOMPLETE', async () => {
    seed('users/cliente1', { name: 'Maria Silva Souza', email: 'maria@example.com', cpf: '52998224725' });
    const res = await checkout(ON_SITE);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('PROFILE_INCOMPLETE');
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('cartão no site aprovado: cobra o total do servidor com os dados do cadastro e confirma', async () => {
    const res = await checkout(ON_SITE);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('paid');
    const input = createCardCharge.mock.calls[0][0] as Record<string, unknown>;
    expect(input).toMatchObject({
      amount: TOTAL,
      installments: 1,
      token: 'ctok_abcdef123456',
      customer: { taxId: '52998224725', cellphone: '11987654321' },
      metadata: { orderId: json.orderId },
    });
    expect(confirmOrderPaid).toHaveBeenCalledWith(json.orderId, 'char_card_1', expect.any(String));
    expect(read(`orders/${json.orderId}`)?.payment).toMatchObject({ txId: 'char_card_1', cardLastFour: '4242' });
  });

  it('cartão recusado: 402, pedido desfeito e recusa contada', async () => {
    createCardCharge.mockResolvedValue({ ok: false, status: 400, error: 'Card declined' });
    const res = await checkout(ON_SITE);
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('DECLINED');
    expect(orders()).toEqual([]);
    expect(read('inventory/prod1_casal')?.reserved).toBe(0);
    expect(recordCardDecline).toHaveBeenCalledWith('cliente1');
  });

  it('sem resposta da AbacatePay no cartão: 202, pedido fica aguardando (a cobrança pode ter passado)', async () => {
    createCardCharge.mockResolvedValue({ ok: false, status: 0, error: 'timeout' });
    const res = await checkout(ON_SITE);
    expect(res.status).toBe(202);
    const { orderId } = await res.json();
    expect(read(`orders/${orderId}`)?.status).toBe('pending_payment');
    expect(read('inventory/prod1_casal')?.reserved).toBe(1);
    expect(recordCardDecline).not.toHaveBeenCalled();
  });

  it('cartão salvo que não é da conta: 404 SAVED_CARD_GONE', async () => {
    const { cardToken: _c, ...rest } = ON_SITE;
    const res = await checkout({ ...rest, savedCardId: 'sc_0123456789abcdef' });
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('SAVED_CARD_GONE');
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('página de pagamento: cria produto e checkout e grava o link no pedido', async () => {
    const res = await checkout();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ checkoutUrl: 'https://pay.example.com/bill_1', totalCents: TOTAL, installments: 1 });
    expect(read(`orders/${json.orderId}`)?.payment).toMatchObject({
      method: 'card',
      checkoutId: 'bill_1',
      checkoutUrl: 'https://pay.example.com/bill_1',
    });
    const product = JSON.parse((calls('/products/create')[0][1] as RequestInit).body as string);
    expect(product.price).toBe(TOTAL);
  });

  it('clique duplo na página de pagamento: devolve o mesmo link, sem outro pedido', async () => {
    const first = await (await checkout()).json();
    const second = await (await checkout()).json();
    expect(second.orderId).toBe(first.orderId);
    expect(second.checkoutUrl).toBe(first.checkoutUrl);
    expect(calls('/checkouts/create')).toHaveLength(1);
    expect(orders()).toHaveLength(1);
    expect(read('inventory/prod1_casal')?.reserved).toBe(1);
  });

  it('outra parcela no segundo clique: não devolve o link da primeira', async () => {
    const first = await (await checkout({ ...HOSTED, installments: 1 })).json();
    const second = await (await checkout({ ...HOSTED, installments: 2 })).json();
    expect(second.orderId).not.toBe(first.orderId);
  });

  it('AbacatePay recusa o checkout: 502, pedido desfeito e produto temporário apagado', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.endsWith('/products/create')) return Response.json({ data: { id: 'prod_abacate_1' } });
      if (u.endsWith('/checkouts/create')) return new Response('{"error":"bad"}', { status: 500 });
      return Response.json({ data: {} });
    });
    expect((await checkout()).status).toBe(502);
    expect(orders()).toEqual([]);
    expect(read('inventory/prod1_casal')?.reserved).toBe(0);
    expect(calls('/products/delete')).toHaveLength(1);
  });

  it('produto não criado (rede): 502 e pedido desfeito', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async () => {
      throw new Error('rede');
    });
    expect((await checkout()).status).toBe(502);
    expect(orders()).toEqual([]);
    expect(read('inventory/prod1_casal')?.reserved).toBe(0);
  });

  it('resposta da cobrança perdida: tocar de novo mostra o mesmo pedido, sem cobrar outra vez', async () => {
    createCardCharge.mockResolvedValue({ ok: false, status: 0, error: 'timeout' });
    const attemptId = '3f0f4a52-6a0e-4c59-9b7e-1f1d6c0a9b11';
    const first = await (await checkout({ ...ON_SITE, attemptId })).json();
    expect(read(`orders/${first.orderId}`)).toMatchObject({ payment: { onSite: true, attemptId } });
    const again = await checkout({ ...ON_SITE, cardToken: 'ctok_outro123456' });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ orderId: first.orderId, status: 'pending' });
    expect(createCardCharge).toHaveBeenCalledTimes(1);
    expect(orders()).toHaveLength(1);
  });

  it('mesmo toque repetido depois de pago: devolve o pedido pago, mesmo com o carrinho já vazio', async () => {
    const attemptId = '3f0f4a52-6a0e-4c59-9b7e-1f1d6c0a9b11';
    const first = await (await checkout({ ...ON_SITE, attemptId })).json();
    seed(`orders/${first.orderId}`, { ...read(`orders/${first.orderId}`), status: 'paid' });
    seed('carts/cliente1', { items: [] });
    const again = await checkout({ ...ON_SITE, attemptId });
    expect(await again.json()).toEqual({ orderId: first.orderId, status: 'paid' });
    expect(createCardCharge).toHaveBeenCalledTimes(1);
  });

  it('pedido em curso com cupom já gasto: o total maior não cobra outra vez', async () => {
    createCardCharge.mockResolvedValue({ ok: false, status: 0, error: 'timeout' });
    const first = await (await checkout(ON_SITE)).json();
    seed(`orders/${first.orderId}`, {
      ...read(`orders/${first.orderId}`),
      couponCode: 'PRIMEIRA',
      totalCents: TOTAL - 2000,
    });
    const again = await checkout({ ...ON_SITE, expectedTotalCents: TOTAL - 2000 });
    expect(await again.json()).toEqual({ orderId: first.orderId, status: 'pending' });
    expect(createCardCharge).toHaveBeenCalledTimes(1);
  });

  // PIX aberto da mesma compra: nasce do próprio pedido do cartão, trocando a cobrança.
  async function pixAberto() {
    createCardCharge.mockResolvedValueOnce({ ok: false, status: 0, error: 'timeout' });
    const { orderId } = await (await checkout(ON_SITE)).json();
    seed(`orders/${orderId}`, { ...read(`orders/${orderId}`), payment: { method: 'pix', txId: 'pix_char_1' } });
    createCardCharge.mockClear();
    return orderId as string;
  }

  it('PIX aberto e a pessoa paga no cartão: o PIX solta a peça e o cartão é cobrado', async () => {
    const pix = await pixAberto();
    seed('inventory/prod1_casal', { quantity: 1, reserved: 1 });
    checkPixStatus.mockResolvedValue({ ok: true, data: { status: 'PENDING' } });
    const res = await checkout(ON_SITE);
    expect(await res.json()).toMatchObject({ status: 'paid' });
    expect(read(`orders/${pix}`)?.status).toBe('cancelled');
    expect(createCardCharge).toHaveBeenCalledTimes(1);
  });

  it('PIX cancelado e o cartão recusado: avisa para não pagar o código antigo', async () => {
    await pixAberto();
    checkPixStatus.mockResolvedValue({ ok: true, data: { status: 'PENDING' } });
    createCardCharge.mockResolvedValueOnce({ ok: false, status: 402, error: 'CARD_DECLINED' });
    const res = await checkout(ON_SITE);
    expect(res.ok).toBe(false);
    expect((await res.json()).error).toContain('não pague aquele código');
  });

  it('PIX já pago e a confirmação atrasada: abre o pedido do PIX sem cobrar o cartão', async () => {
    const pix = await pixAberto();
    checkPixStatus.mockResolvedValue({ ok: true, data: { status: 'PAID' } });
    expect(await (await checkout(ON_SITE)).json()).toEqual({ orderId: pix, status: 'paid' });
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('sem conseguir conferir o PIX: não cobra o cartão', async () => {
    await pixAberto();
    checkPixStatus.mockResolvedValue({ ok: false, status: 500 });
    const res = await checkout(ON_SITE);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('PIX_UNKNOWN');
    expect(createCardCharge).not.toHaveBeenCalled();
  });

  it('dois envios do mesmo toque ao mesmo tempo: uma cobrança e um pedido', async () => {
    const attemptId = '3f0f4a52-6a0e-4c59-9b7e-1f1d6c0a9b11';
    const both = await Promise.all([checkout({ ...ON_SITE, attemptId }), checkout({ ...ON_SITE, attemptId })]);
    const [a, b] = await Promise.all(both.map(r => r.json()));
    expect(a.orderId).toBe(b.orderId);
    expect(createCardCharge).toHaveBeenCalledTimes(1);
    expect(orders()).toHaveLength(1);
  });

  it('cartão recusado: o segundo cartão é cobrado', async () => {
    createCardCharge.mockResolvedValueOnce({ ok: false, status: 402, error: 'declined' });
    expect((await checkout(ON_SITE)).status).toBe(402);
    expect((await (await checkout(ON_SITE)).json()).status).toBe('paid');
    expect(createCardCharge).toHaveBeenCalledTimes(2);
  });
});
