import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, resetDb, seed } from '@/test/fakeFirestore';

import { GET } from './route';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));

const get = (token: string | null) => GET(apiReq('/api/painel/esperando', { method: 'GET', token }));
const request = (id: string, productId: string, variantId: string, extra = {}) =>
  seed(`restockRequests/${id}`, {
    productId,
    variantId,
    email: `${id}@exemplo.com`,
    createdAt: '2026-12-01',
    ...extra,
  });

describe('GET /api/painel/esperando', () => {
  beforeEach(() => {
    resetDb();
    request('ana', 'king', 'cinza');
    request('bia', 'king', 'cinza');
    request('caio', 'queen', 'azul');
  });

  it.each([
    [null, 401],
    ['cliente', 403],
    ['vendedor-sem-2fa', 403],
  ])('só a equipe com a segunda etapa lê (%s): %i', async (token, status) => {
    expect((await get(token)).status).toBe(status);
  });

  it('conta por SKU e não devolve e-mail de ninguém', async () => {
    const res = await get('vendedor');
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ waiting: { king_cinza: 2, queen_azul: 1 } });
    expect(body).not.toContain('@');
  });

  it('quem já está sendo avisado não conta', async () => {
    request('bia', 'king', 'cinza', { claimedAt: '2026-12-02' });
    expect((await (await get('vendedor')).json()).waiting.king_cinza).toBe(1);
  });
});
