import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const trackObjects = vi.fn(async (_codes: string[]) => new Map());
vi.mock('@/lib/correiosRastro', () => ({
  trackObjects: (codes: string[]) => trackObjects(codes),
  timelineEvents: () => [{ date: '01/12/2026', time: '10:00', location: 'Blumenau', status: 'Postado' }],
  expectedDelivery: () => null,
}));

import { apiReq, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { GET } = await import('./route');

const track = (code: string, token: string | null = null) =>
  GET(apiReq(`/api/tracking/${encodeURIComponent(code)}`, { method: 'GET', token }), {
    params: Promise.resolve({ code }),
  });

describe('GET /api/tracking/[code]', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    trackObjects.mockResolvedValue(new Map([['AB123456789BR', {}]]));
  });

  it('código dos Correios: consulta sem login', async () => {
    const res = await track('ab 123456789 br');
    expect(res.status).toBe(200);
    expect(trackObjects).toHaveBeenCalledWith(['AB123456789BR']);
  });

  it('texto fora do formato dos Correios: 400 sem chamar a API com as credenciais da loja', async () => {
    for (const code of ['1234567890', 'ABCDEFGHIJK', 'AB1234567890']) {
      expect((await track(code)).status).toBe(400);
    }
    expect(trackObjects).not.toHaveBeenCalled();
  });

  it('por pedido: só o dono ou a equipe', async () => {
    seed('orders/ord_0123456789abcdef', {
      userId: 'cliente1',
      delivery: { trackingCode: 'AB123456789BR', carrier: 'correios' },
    });
    expect((await track('ord_0123456789abcdef')).status).toBe(401);
    expect((await track('ord_0123456789abcdef', 'outro')).status).toBe(403);
    expect((await track('ord_0123456789abcdef', 'cliente')).status).toBe(200);
    expect((await track('ord_0123456789abcdef', 'vendedor')).status).toBe(200);
  });
});
