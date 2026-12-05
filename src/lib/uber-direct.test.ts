import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ token: 't', expiresAt: Date.now() + 3_600_000 }) }), set: async () => {} }) }) },
}));

process.env.UBER_DIRECT_SANDBOX_CREDS = JSON.stringify({ clientId: 'c', clientSecret: 's', customerId: 'cust' });
const { uberCreateDelivery, buildUberAddress, uberErrorMessage, uberDropoffRules, uberPincode } = await import('./uber-direct');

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

describe('uberDropoffRules', () => {
  it('sem nada ligado, só volta para a loja', () => {
    expect(uberDropoffRules({}, 50000)).toEqual({ undeliverableAction: 'return', pin: false });
  });
  it('código só a partir do valor configurado', () => {
    expect(uberDropoffRules({ uberPinEnabled: true, uberPinMinCents: 30000 }, 29999).pin).toBe(false);
    expect(uberDropoffRules({ uberPinEnabled: true, uberPinMinCents: 30000 }, 30000))
      .toMatchObject({ pin: true, verification: { pincode: { enabled: true } } });
  });
  it('foto e assinatura entram na verificação', () => {
    expect(uberDropoffRules({ uberPictureRequired: true, uberSignatureRequired: true }, 100).verification).toEqual({
      picture: true,
      signature_requirement: { enabled: true, collect_signer_name: true, collect_signer_relationship: false },
    });
  });
  it('deixar na porta só sem código e sem assinatura (doc da Uber)', () => {
    expect(uberDropoffRules({ uberUndeliverableAction: 'leave_at_door' }, 100).undeliverableAction).toBe('leave_at_door');
    expect(uberDropoffRules({ uberUndeliverableAction: 'leave_at_door', uberSignatureRequired: true }, 100).undeliverableAction).toBe('return');
    expect(uberDropoffRules({ uberUndeliverableAction: 'leave_at_door', uberPinEnabled: true }, 100).undeliverableAction).toBe('return');
    expect(uberDropoffRules({ uberUndeliverableAction: 'discard' }, 100).undeliverableAction).toBe('return');
  });
});

describe('uberPincode', () => {
  it('lê o código da corrida e ignora valor estranho', () => {
    expect(uberPincode({ dropoff: { verification_requirements: { pincode: { value: '6066' } } } })).toBe('6066');
    expect(uberPincode({ dropoff: { verification_requirements: { pincode: { value: '<b>' } } } })).toBeUndefined();
    expect(uberPincode(undefined)).toBeUndefined();
  });
});

describe('uberCreateDelivery: exigências da entrega', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('manda a verificação e devolve o código', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      id: 'del_1', status: 'pending', dropoff: { verification_requirements: { pincode: { enabled: true, value: '4827' } } },
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await uberCreateDelivery({ ...base, dropoffVerification: { pincode: { enabled: true } }, undeliverableAction: 'return' }, true);
    const body = JSON.parse((fetchMock.mock.calls.at(-1) as unknown as [string, { body: string }])[1].body);
    expect(body).toMatchObject({ dropoff_verification: { pincode: { enabled: true } }, undeliverable_action: 'return' });
    expect(r.pincode).toBe('4827');
  });
});
