import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ token: 't', expiresAt: Date.now() + 3_600_000 }) }), set: async () => {} }) }) },
}));

process.env.UBER_DIRECT_SANDBOX_CREDS = JSON.stringify({ clientId: 'c', clientSecret: 's', customerId: 'cust' });
const { uberCreateDelivery, buildUberAddress, uberErrorMessage } = await import('./uber-direct');

const base = {
  orderId: 'ord_1', pickupName: 'Loja', pickupAddress: '{}', pickupPhoneNumber: '+5547999999999',
  dropoffName: 'Cliente', dropoffAddress: '{}', dropoffPhoneNumber: '+5547988888888', manifestItems: [{ name: 'Jogo', quantity: 1 }],
};

describe('uberCreateDelivery: chave por tentativa', () => {
  afterEach(() => vi.unstubAllGlobals());
  async function corpo(attempt?: number) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'del_1', tracking_url: 'u', fee: 1000, status: 'pending' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await uberCreateDelivery({ ...base, attempt }, true);
    return JSON.parse((fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }])[1].body);
  }
  it('primeira corrida usa o id do pedido', async () => {
    expect(await corpo()).toMatchObject({ idempotency_key: 'ord_1', external_id: 'ord_1', manifest_reference: 'ord_1' });
  });
  it('depois de cancelar, a nova corrida usa outra chave', async () => {
    expect(await corpo(2)).toMatchObject({ idempotency_key: 'ord_1-2', external_id: 'ord_1-2', manifest_reference: 'ord_1' });
  });
});

describe('uberCreateDelivery: 409 duplicate_delivery', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('devolve a corrida que já existe com a mesma chave', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/deliveries?')) {
        return new Response(JSON.stringify({ data: [
          { id: 'del_outro', external_id: 'ord_9', status: 'pending' },
          { id: 'del_1', external_id: 'ord_1-2', tracking_url: 'u', fee: 900, status: 'pickup' },
        ] }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'duplicate_delivery' }), { status: 409 });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(uberCreateDelivery({ ...base, attempt: 2 }, true)).resolves.toMatchObject({ deliveryId: 'del_1', feeCents: 900, status: 'pickup' });
  });

  it('sem achar a corrida, continua falhando com o 409', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/deliveries?')
      ? new Response(JSON.stringify({ data: [] }), { status: 200 })
      : new Response(JSON.stringify({ code: 'duplicate_delivery' }), { status: 409 })));
    await expect(uberCreateDelivery(base, true)).rejects.toThrow(/falhou: 409/);
  });
});

describe('uberErrorMessage', () => {
  const e = (m: string) => new Error(m);
  it('traduz o código da Uber', () => {
    expect(uberErrorMessage(e('Uber Direct quote falhou: 400 {"code":"address_undeliverable","message":"The specified location is not in a deliverable area."}')))
      .toBe('a Uber não entrega nesse endereço');
  });
  it('sem código conhecido, usa o status da doc', () => {
    expect(uberErrorMessage(e('Uber Direct create delivery falhou: 403 {"message":"tax_form_required"}'))).toMatch(/formulário de imposto/);
    expect(uberErrorMessage(e('Uber Direct create delivery falhou: 429 '))).toMatch(/limitou/);
  });
  it('senão a mensagem, o código ou o status', () => {
    expect(uberErrorMessage(e('Uber Direct quote falhou: 400 {"code":"weird","message":"Pickup window too small"}'))).toBe('Pickup window too small');
    expect(uberErrorMessage(e('Uber Direct quote falhou: 500 '))).toBe('erro 500 da Uber');
    expect(uberErrorMessage(e('fetch failed'))).toBe('sem resposta da Uber');
  });
});

describe('buildUberAddress', () => {
  it('rua e número na linha 1, complemento e bairro na linha 2', () => {
    expect(JSON.parse(buildUberAddress({ street: 'Rua XV', number: '234', complement: 'Apto 5', neighborhood: 'Centro', city: 'Blumenau', state: 'SC', zipCode: '89010-400' })))
      .toEqual({ street_address: ['Rua XV, 234', 'Apto 5 - Centro'], city: 'Blumenau', state: 'SC', zip_code: '89010400', country: 'BR' });
  });
  it('sem complemento nem bairro, uma linha só', () => {
    expect(JSON.parse(buildUberAddress({ street: 'Rua XV', number: ' ', city: 'Blumenau', state: 'SC', zipCode: '89010400' })).street_address)
      .toEqual(['Rua XV']);
  });
});
