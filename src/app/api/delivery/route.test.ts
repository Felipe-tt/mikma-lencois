import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { adminAuth } from '@/lib/firebase/admin';
import { uberDirectConfigured, uberQuote, uberCreateDelivery, uberCancelDelivery } from '@/lib/shipping/uberDirect';

import { POST, DELETE } from './route';

// ── Firestore em memória (mesmo padrão do teste de update-status) ──────────
const orders: Record<string, Record<string, unknown>> = {};
const users: Record<string, Record<string, unknown>> = {};
const settingsDocs: Record<string, Record<string, unknown>> = {};

function flattenPatch(current: Record<string, unknown> | undefined, patch: Record<string, unknown>) {
  const result: Record<string, unknown> = { ...(current ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (key.includes('.')) {
      const [top, ...rest] = key.split('.');
      const sub = rest.join('.');
      result[top] = { ...((result[top] as Record<string, unknown>) ?? {}), [sub]: value };
    } else if (key === 'timeline') {
      const existing = (result.timeline as unknown[]) ?? [];
      result.timeline = [...existing, value];
    } else {
      result[key] = value;
    }
  }
  return result;
}

// Custos internos do pedido (orders/{id}/interno/custos), por id do pedido.
const costs: Record<string, Record<string, unknown>> = {};

function makeDocRef(
  store: Record<string, Record<string, unknown>>,
  id: string,
): {
  get: () => Promise<{ exists: boolean; id: string; data: () => Record<string, unknown> | undefined }>;
  update: (patch: Record<string, unknown>) => Promise<void>;
  set: (data: Record<string, unknown>) => Promise<void>;
  collection: () => { doc: () => ReturnType<typeof makeDocRef> };
} {
  return {
    get: async () => ({ exists: id in store, id, data: () => store[id] }),
    update: vi.fn(async (patch: Record<string, unknown>) => {
      store[id] = flattenPatch(store[id], patch);
    }),
    set: async (data: Record<string, unknown>) => {
      store[id] = { ...store[id], ...data };
    },
    collection: () => ({ doc: () => makeDocRef(costs, id) }),
  };
}

vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => 'MOCK_TIMESTAMP',
    arrayUnion: (v: unknown) => v,
    delete: () => undefined,
    increment: (n: number) => ({ increment: n }),
  },
}));

vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {
    verifyIdToken: vi.fn(),
    getUser: vi.fn(async () => ({ email: 'cliente@example.com' })),
  },
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => makeDocRef(name === 'orders' ? orders : name === 'users' ? users : settingsDocs, id),
    }),
    batch: () => {
      const pending: Array<() => Promise<void>> = [];
      return {
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => {
          pending.push(() => ref.set(data));
        },
        update: (ref: ReturnType<typeof makeDocRef>, patch: Record<string, unknown>) => {
          pending.push(() => ref.update(patch));
        },
        commit: async () => {
          for (const apply of pending) await apply();
        },
      };
    },
    // Transação simplificada: lê e aplica na hora (o teste é sequencial).
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
        update: (
          ref: { update: (p: Record<string, unknown>) => Promise<void> },
          patch: Record<string, unknown>,
        ) => void;
        set: (ref: { set: (d: Record<string, unknown>) => Promise<void> }, data: Record<string, unknown>) => void;
      }) => Promise<T>,
    ) => {
      const pending: Array<() => Promise<void>> = [];
      const result = await fn({
        get: ref => ref.get(),
        update: (ref, patch) => {
          pending.push(() => ref.update(patch));
        },
        set: (ref, data) => {
          pending.push(() => ref.set(data));
        },
      });
      for (const apply of pending) await apply();
      return result;
    },
  },
}));

vi.mock('@/lib/platform/rateLimit', () => ({
  rateLimit: vi.fn(async () => true),
  rateLimitRetryAfter: vi.fn(() => 0),
}));

const trackObjects = vi.fn(async (_codes: string[]) => new Map<string, unknown>());
vi.mock('@/lib/shipping/correiosTracking', () => ({
  trackObjects: (codes: string[]) => trackObjects(codes),
  postedAt: (o: unknown) => (o ? 'ontem' : null),
}));
vi.mock('@/lib/shipping/shippingLedger', () => ({
  recordShippingSpent: vi.fn(async () => {}),
}));

vi.mock('@/lib/shipping/uberDirect', () => ({
  uberCreateDelivery: vi.fn(),
  uberCancelDelivery: vi.fn(),
  uberDirectConfigured: vi.fn(() => false),
  uberQuote: vi.fn(),
  buildUberAddress: vi.fn(() => '{}'),
  uberItemSize: () => ({ size: 'medium' }),
  uberDropoffRules: () => ({ verification: undefined, undeliverableAction: undefined, pin: false }),
  uberCreateRejectedStatus: () => null,
  uberErrorMessage: (e: unknown) => String(e),
}));

function req(method: 'POST' | 'DELETE', body: unknown, token = 'valid-token') {
  return new NextRequest('https://mikma.com.br/api/delivery', {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}

const validAddress = {
  cep: '89010-000',
  street: 'Rua Teste',
  number: '123',
  neighborhood: 'Centro',
  city: 'Blumenau',
  state: 'SC',
};

describe('POST /api/delivery (despacho)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(orders)) delete orders[k];
    for (const k of Object.keys(users)) delete users[k];
    for (const k of Object.keys(settingsDocs)) delete settingsDocs[k];
    (adminAuth.verifyIdToken as ReturnType<typeof vi.fn>).mockResolvedValue({
      uid: 'seller-1',
      role: 'seller',
      mfaOk: ['f1'],
      firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'f1' },
    });
  });

  it('rejeita sem token', async () => {
    const res = await POST(req('POST', { orderId: 'order-1' }, ''));
    expect(res.status).toBe(401);
  });

  it('rejeita quem não é seller/admin', async () => {
    (adminAuth.verifyIdToken as ReturnType<typeof vi.fn>).mockResolvedValue({ uid: 'buyer-1', role: '' });
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(403);
  });

  it('rejeita pedido inexistente', async () => {
    const res = await POST(req('POST', { orderId: 'order-inexistente' }));
    expect(res.status).toBe(404);
  });

  it('rejeita pedido em status que não pode ser despachado', async () => {
    orders['order-1'] = { status: 'shipped', items: [], delivery: {} };
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(409);
  });

  it('retirada na loja: vai direto pra delivered', async () => {
    orders['order-1'] = { status: 'paid', items: [], delivery: { carrier: 'pickup' } };
    const res = await POST(req('POST', { orderId: 'order-1' }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.carrier).toBe('pickup');
    expect(orders['order-1'].status).toBe('delivered');
  });

  it('retirada na loja: desistência que chega depois da primeira leitura trava na transação', async () => {
    // Primeira leitura sem a desistência; a releitura (na transação) já com ela.
    let reads = 0;
    orders['order-1'] = {
      status: 'paid',
      items: [],
      delivery: { carrier: 'pickup' },
      get cancelRequest() {
        return reads++ === 0 ? undefined : { at: '2026-12-17T10:00:00Z' };
      },
    };
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/desistir/);
    expect(orders['order-1'].status).toBe('paid');
  });

  it('Correios/Jadlog: não despacha por aqui (é manual, com código de rastreio)', async () => {
    for (const carrier of ['correios_sedex', 'correios_pac', 'jadlog_package']) {
      orders['order-1'] = {
        status: 'paid',
        userId: 'user-1',
        items: [{ productId: 'p1', productName: 'Lençol', quantity: 1, unitPrice: 30000 }],
        address: validAddress,
        delivery: { carrier, priceCents: 4500, realPriceCents: 4500 },
      };
      const res = await POST(req('POST', { orderId: 'order-1' }));
      expect(res.status).toBe(400);
      expect(orders['order-1'].status).toBe('paid');
    }
  });
});

describe('POST /api/delivery (Uber Direct, custo recotado)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(orders)) delete orders[k];
    for (const k of Object.keys(users)) delete users[k];
    for (const k of Object.keys(costs)) delete costs[k];
    (adminAuth.verifyIdToken as ReturnType<typeof vi.fn>).mockResolvedValue({
      uid: 'seller-1',
      role: 'seller',
      mfaOk: ['f1'],
      firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'f1' },
    });
    vi.mocked(uberDirectConfigured).mockReturnValue(true);
    vi.mocked(uberCreateDelivery).mockResolvedValue({
      deliveryId: 'del_1',
      status: 'pending',
      trackingUrl: 'https://uber/t',
      feeCents: 1500,
    } as Awaited<ReturnType<typeof uberCreateDelivery>>);
  });

  const uberOrder = (delivery: Record<string, unknown>) => ({
    status: 'paid',
    userId: 'user-1',
    address: validAddress,
    items: [{ productId: 'p1', productName: 'Lençol', quantity: 1, unitPrice: 30000 }],
    delivery: { carrier: 'uber_direct', ...delivery },
  });

  it('frete grátis: compara com o custo cotado, não com o 0 que o cliente pagou', async () => {
    orders['order-1'] = uberOrder({ priceCents: 0, realPriceCents: 1500 });
    vi.mocked(uberQuote).mockResolvedValue({ quoteId: 'q1', feeCents: 1500 } as Awaited<ReturnType<typeof uberQuote>>);
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(200);
    expect(orders['order-1'].status).toBe('shipped');
  });

  it('pedido novo: custo cotado vem dos custos internos, e o custo do despacho vai para lá', async () => {
    orders['order-1'] = uberOrder({ priceCents: 0 });
    costs['order-1'] = { realPriceCents: 1500 };
    vi.mocked(uberQuote).mockResolvedValue({ quoteId: 'q1', feeCents: 1500 } as Awaited<ReturnType<typeof uberQuote>>);
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(200);
    expect(orders['order-1'].status).toBe('shipped');
    expect(costs['order-1']).toMatchObject({ realPriceCents: 1500, shippingCostCents: 1500 });
    // O pedido, que o cliente lê, não leva custo.
    expect((orders['order-1'].delivery as Record<string, unknown>).shippingCostCents).toBeUndefined();
    // Nem a nota do despacho com o status da Uber: essa fica com a equipe.
    expect(orders['order-1'].timeline).toEqual([{ status: 'shipped', at: expect.any(String) }]);
    expect(costs['order-1'].timeline).toEqual(
      expect.objectContaining({ note: expect.stringContaining('Despachado via Uber Direct') }),
    );
  });

  it('pedido novo: custo subiu desde o checkout pede confirmação', async () => {
    orders['order-1'] = uberOrder({ priceCents: 0 });
    costs['order-1'] = { realPriceCents: 1500 };
    vi.mocked(uberQuote).mockResolvedValue({ quoteId: 'q1', feeCents: 2600 } as Awaited<ReturnType<typeof uberQuote>>);
    const res = await POST(req('POST', { orderId: 'order-1' }));
    expect(res.status).toBe(409);
    expect((await res.json()).overspendCents).toBe(1100);
  });

  it('pede confirmação quando a Uber subiu o preço desde o checkout', async () => {
    orders['order-1'] = uberOrder({ priceCents: 0, realPriceCents: 1500 });
    vi.mocked(uberQuote).mockResolvedValue({ quoteId: 'q1', feeCents: 2600 } as Awaited<ReturnType<typeof uberQuote>>);
    const res = await POST(req('POST', { orderId: 'order-1' }));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error).toBe('overspend_confirmation_required');
    expect(json.overspendCents).toBe(1100);
    // Valores em reais no formato da loja (antes saía "R$ 26.00").
    expect(json.message.replace(/\u00a0/g, ' ')).toContain('Uber Direct (R$ 26,00)');
    expect(json.message.replace(/\u00a0/g, ' ')).toContain('checkout (R$ 15,00)');
    expect(uberCreateDelivery).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/delivery (cancelamento)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const k of Object.keys(orders)) delete orders[k];
    for (const k of Object.keys(costs)) delete costs[k];
    (adminAuth.verifyIdToken as ReturnType<typeof vi.fn>).mockResolvedValue({
      uid: 'seller-1',
      role: 'seller',
      email: 'seller@mikma.com.br',
      mfaOk: ['f1'],
      firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'f1' },
    });
  });

  it('rejeita cancelar pedido que não está "shipped"', async () => {
    orders['order-1'] = { status: 'preparing', delivery: {} };
    const res = await DELETE(req('DELETE', { orderId: 'order-1', reason: 'teste' }));
    expect(res.status).toBe(409);
  });

  it('despacho manual: reverte pra preparing e limpa os dados de entrega', async () => {
    orders['order-1'] = { status: 'shipped', delivery: { carrier: 'correios_sedex', trackingCode: 'AA123456789BR' } };

    const res = await DELETE(req('DELETE', { orderId: 'order-1', reason: 'endereço errado' }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(orders['order-1'].status).toBe('preparing');
    const delivery = orders['order-1'].delivery as Record<string, unknown>;
    expect(delivery.carrier).toBeNull();
    expect(delivery.trackingCode).toBeNull();
    // Quem cancelou e o motivo não vão para o pedido, que o cliente lê.
    expect(orders['order-1'].timeline).toEqual([{ status: 'delivery_cancelled', at: expect.any(String) }]);
    expect(costs['order-1'].timeline).toEqual(
      expect.objectContaining({ note: expect.stringContaining('endereço errado') }),
    );
  });

  it('etiqueta dos Correios: a já postada sai do pedido, a não postada fica', async () => {
    const label = { id: 'pp1', codigoObjeto: 'AA123456789BR' };
    const shipped = () => ({ status: 'shipped', delivery: { carrier: 'correios_pac', prePostagem: label } });
    const labelNow = () => (orders['order-1'].delivery as Record<string, unknown>).prePostagem;

    orders['order-1'] = shipped();
    trackObjects.mockResolvedValueOnce(new Map());
    await DELETE(req('DELETE', { orderId: 'order-1', reason: 'toque errado' }));
    expect(labelNow()).toEqual(label);

    orders['order-1'] = shipped();
    trackObjects.mockResolvedValueOnce(new Map([[label.codigoObjeto, 'postado']]));
    await DELETE(req('DELETE', { orderId: 'order-1', reason: 'pacote voltou' }));
    expect(labelNow()).toBeUndefined();

    // Correios sem resposta: descarta, é só gerar outra.
    orders['order-1'] = shipped();
    trackObjects.mockRejectedValueOnce(new Error('fora do ar'));
    await DELETE(req('DELETE', { orderId: 'order-1', reason: 'pacote voltou' }));
    expect(labelNow()).toBeUndefined();
  });

  it('Uber: limpa entregador, mapa e último status da corrida cancelada', async () => {
    orders['order-1'] = {
      status: 'shipped',
      selectedShipping: { carrier: 'uber_direct' },
      delivery: {
        carrier: 'uber_direct',
        uberDirectDeliveryId: 'del_1',
        uberAttempts: 1,
        uberLastStatus: 'pickup',
        courierName: 'João',
        courierLat: -26.9,
        courierLng: -49.0,
        routePoints: [
          { lat: 1, lng: 1 },
          { lat: 2, lng: 2 },
        ],
        routeExact: true,
        pin: '1234',
        pickupImminentAt: 'x',
      },
    };
    const res = await DELETE(req('DELETE', { orderId: 'order-1', reason: 'cliente pediu' }));
    expect(res.status).toBe(200);
    expect(uberCancelDelivery).toHaveBeenCalled();
    const d = orders['order-1'].delivery as Record<string, unknown>;
    expect(orders['order-1'].status).toBe('preparing');
    for (const f of [
      'uberDirectDeliveryId',
      'uberLastStatus',
      'courierName',
      'courierLat',
      'courierLng',
      'routePoints',
      'routeExact',
      'pin',
      'pickupImminentAt',
    ]) {
      expect(d[f], f).toBeNull();
    }
  });

  it('entregue enquanto a corrida era cancelada: não volta para preparando', async () => {
    orders['order-1'] = { status: 'shipped', delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1' } };
    vi.mocked(uberCancelDelivery).mockImplementationOnce(async () => {
      orders['order-1'] = { ...orders['order-1'], status: 'delivered' };
      return undefined as never;
    });
    const res = await DELETE(req('DELETE', { orderId: 'order-1', reason: 'teste' }));
    expect(res.status).toBe(409);
    expect(orders['order-1'].status).toBe('delivered');
  });

  it('aviso de cancelamento da Uber chegou antes: só registra quem cancelou', async () => {
    orders['order-1'] = { status: 'shipped', delivery: { carrier: 'uber_direct', uberDirectDeliveryId: 'del_1' } };
    vi.mocked(uberCancelDelivery).mockImplementationOnce(async () => {
      orders['order-1'] = {
        status: 'preparing',
        delivery: { carrier: null, uberDirectDeliveryId: null, uberAttempts: 2 },
      };
      return undefined as never;
    });
    const res = await DELETE(req('DELETE', { orderId: 'order-1', reason: 'teste' }));
    expect(res.status).toBe(200);
    expect((orders['order-1'].delivery as Record<string, unknown>).uberAttempts).toBe(2);
    expect(costs['order-1'].timeline).toEqual(expect.objectContaining({ note: expect.stringContaining('teste') }));
  });
});
