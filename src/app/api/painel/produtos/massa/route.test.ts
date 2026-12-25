import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/revalidateProduct', () => ({ revalidateProduct: () => {} }));
vi.mock('@/lib/repriceSite', () => ({ repriceCarts: async () => 0 }));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { POST } = await import('./route');
const { GET: precoGET } = await import('../../preco/[id]/route');

const massa = (ids: string[], changes: unknown) =>
  POST(apiReq('/api/painel/produtos/massa', { token: 'vendedor', body: { ids, changes } }));
const preco = (id: string) =>
  precoGET(apiReq(`/api/painel/preco/${id}`, { method: 'GET', token: 'vendedor' }), {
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
    const res = await massa(['antigo', 'novo'], { price: { mode: 'add', cents: 100 } });
    expect(res.status).toBe(200);
    expect(read('products/antigo')).not.toHaveProperty('storePrice');
    expect(read('products/novo')).not.toHaveProperty('storePrice');
    expect(read('products/antigo/interno/loja')).toMatchObject({ storePrice: 1100 });
    expect(read('products/novo/interno/loja')).toMatchObject({ storePrice: 2100 });
  });

  it('mudar só a visibilidade não mexe no preço da loja', async () => {
    expect((await massa(['antigo'], { active: false })).status).toBe(200);
    expect(read('products/antigo')).toMatchObject({ storePrice: 1000, active: false });
    expect(read('products/antigo/interno/loja')).toBeUndefined();
  });

  it('detalhe do preço lê do interno e, antes da migração, do produto', async () => {
    expect((await (await preco('novo')).json()).storePrice).toBe(2000);
    expect((await (await preco('antigo')).json()).storePrice).toBe(1000);
  });
});
