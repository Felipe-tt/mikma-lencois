import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/settings/settings', () => ({
  getSettings: async () => ({
    uberDirectSandboxMode: false,
    storeAddress: 'Rua da Loja',
    storeNumber: '1',
    storeCity: 'Blumenau',
    storeState: 'SC',
    originCep: '89010000',
    storePhone: '47999990000',
  }),
}));
vi.mock('@/lib/platform/piiCrypto', () => ({ withPii: (d: unknown) => d ?? {} }));
const recordShippingSpent = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingSpent }));
vi.mock('@/lib/returns/avisarCliente', () => ({ avisarCliente: vi.fn(async () => {}) }));
vi.mock('@/lib/shipping/productWeights', () => ({ productWeights: async () => new Map() }));
const uberCancelDelivery = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/shipping/uberDirect', () => ({
  uberDirectConfigured: () => true,
  buildUberAddress: () => 'endereco',
  formatPhone: (p: string) => p,
  uberQuote: async () => ({ quoteId: 'q1' }),
  uberCreateDelivery: async () => ({ deliveryId: 'c1', trackingUrl: 'https://t', feeCents: 1500, status: 'pending' }),
  uberCancelDelivery,
  uberItemSize: () => ({}),
  uberCreateRejectedStatus: () => null,
  uberErrorMessage: () => 'erro',
}));
const { POST, DELETE } = await import('./route');

const params = { params: Promise.resolve({ returnId: 'r1' }) };
const chamar = () => POST(apiReq('/api/painel/trocas/r1/coleta-uber', { token: 'vendedor' }), params);
const cancelar = () =>
  DELETE(apiReq('/api/painel/trocas/r1/coleta-uber', { token: 'vendedor', method: 'DELETE' }), params);

describe('/api/painel/trocas/[returnId]/coleta-uber', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    seed('orders/o1', {
      userId: 'cliente1',
      customerName: 'Maria',
      address: { street: 'Rua A', number: '10', city: 'Blumenau', state: 'SC', cep: '89010000' },
    });
    seed('users/cliente1', { phone: '47988887777' });
  });

  it('chamar: valor e modo de teste vão para os custos internos, não para a troca que o cliente lê', async () => {
    seed('returns/r1', {
      orderId: 'o1',
      userId: 'cliente1',
      status: 'aprovada',
      devolverPor: 'uber',
      items: [{ productId: 'p1', productName: 'Lençol', quantity: 1 }],
    });
    const res = await chamar();
    expect(res.status).toBe(200);
    expect((await res.json()).coletaUber).toMatchObject({ deliveryId: 'c1', feeCents: 1500, sandbox: false });
    const coleta = (read('returns/r1') as { coletaUber: Record<string, unknown> }).coletaUber;
    expect(coleta).toMatchObject({ deliveryId: 'c1', status: 'pending' });
    expect(coleta).not.toHaveProperty('feeCents');
    expect(coleta).not.toHaveProperty('sandbox');
    expect(read('returns/r1/interno/custos')).toEqual({
      coletaDeliveryId: 'c1',
      coletaFeeCents: 1500,
      coletaSandbox: false,
    });
    expect(recordShippingSpent).toHaveBeenCalledWith(1500);
  });

  it('cancelar: usa o modo de teste dos custos e apaga o custo junto com a coleta', async () => {
    seed('returns/r1', { orderId: 'o1', status: 'aprovada', devolverPor: 'uber', coletaUber: { deliveryId: 'c1' } });
    seed('returns/r1/interno/custos', { coletaDeliveryId: 'c1', coletaFeeCents: 1500, coletaSandbox: true });
    expect((await cancelar()).status).toBe(200);
    expect(uberCancelDelivery).toHaveBeenCalledWith('c1', expect.any(String), expect.any(String), true);
    expect(read('returns/r1')).not.toHaveProperty('coletaUber');
    expect(read('returns/r1/interno/custos')).toBeUndefined();
  });

  it('troca antiga: cancela com o modo de teste gravado na própria coleta', async () => {
    seed('returns/r1', {
      orderId: 'o1',
      status: 'aprovada',
      devolverPor: 'uber',
      coletaUber: { deliveryId: 'c9', feeCents: 900, sandbox: true },
    });
    expect((await cancelar()).status).toBe(200);
    expect(uberCancelDelivery).toHaveBeenCalledWith('c9', expect.any(String), expect.any(String), true);
  });
});
