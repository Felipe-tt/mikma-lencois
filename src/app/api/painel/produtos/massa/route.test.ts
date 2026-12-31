import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/catalog/revalidateProduct', () => ({ revalidateProduct: () => {} }));
vi.mock('@/lib/catalog/repriceSite', () => ({ repriceCarts: async () => 0 }));
const { POST } = await import('./route');
const { GET: priceGET } = await import('../../preco/[id]/route');

const bulk = (ids: string[], changes: unknown) =>
  POST(apiReq('/api/painel/produtos/massa', { token: 'vendedor', body: { ids, changes } }));
const price = (id: string) =>
  priceGET(apiReq(`/api/painel/preco/${id}`, { method: 'GET', token: 'vendedor' }), {
    params: Promise.resolve({ id }),
  });

describe('preço da loja física no interno do produto', () => {
  beforeEach(() => {
    resetDb();
    seed('settings/store', {});
    // Antigo: preço da loja ainda no produto. Novo: no interno.
    seed('products/antigo', { name: 'A', price: 1000, storePrice: 1000, active: true });
    seed('products/novo', { name: 'B', price: 2000, active: true });
    seed('products/novo/interno/loja', { storePrice: 2000 });
  });

  it('alteração em massa parte do interno (ou do antigo) e grava só no interno', async () => {
    const res = await bulk(['antigo', 'novo'], { price: { mode: 'add', cents: 100 } });
    expect(res.status).toBe(200);
    expect(read('products/antigo')).not.toHaveProperty('storePrice');
    expect(read('products/novo')).not.toHaveProperty('storePrice');
    expect(read('products/antigo/interno/loja')).toMatchObject({ storePrice: 1100 });
    expect(read('products/novo/interno/loja')).toMatchObject({ storePrice: 2100 });
  });

  it('repetir o mesmo aumento depois de a resposta se perder não aumenta de novo', async () => {
    const body = { ids: ['novo'], changes: { price: { mode: 'pct', pct: 10 } }, from: [2000] };
    const send = () => POST(apiReq('/api/painel/produtos/massa', { token: 'vendedor', body }));
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(409);
    expect(read('products/novo/interno/loja')).toMatchObject({ storePrice: 2200 });
  });

  it('mudar só a visibilidade não mexe no preço da loja', async () => {
    expect((await bulk(['antigo'], { active: false })).status).toBe(200);
    expect(read('products/antigo')).toMatchObject({ storePrice: 1000, active: false });
    expect(read('products/antigo/interno/loja')).toBeUndefined();
  });

  it('detalhe do preço lê do interno e, antes da migração, do produto', async () => {
    expect((await (await price('novo')).json()).storePrice).toBe(2000);
    expect((await (await price('antigo')).json()).storePrice).toBe(1000);
  });
});
