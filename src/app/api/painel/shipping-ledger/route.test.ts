import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const recomputeShippingLedger = vi.fn(async () => ({ balanceCents: 0 }));
const readShippingLedger = vi.fn(async () => ({ balanceCents: 0 }));
vi.mock('@/lib/shipping-ledger', () => ({ recomputeShippingLedger, readShippingLedger }));

import { apiReq } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';
const { GET, POST } = await import('./route');

const call = (method: 'GET' | 'POST', token: string | null) =>
  (method === 'GET' ? GET : POST)(apiReq('/api/painel/shipping-ledger', { method, token }));

describe('/api/painel/shipping-ledger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
  });

  it('cliente e equipe sem a segunda etapa não leem nem refazem', async () => {
    for (const token of [null, 'cliente', 'vendedor-sem-2fa']) {
      expect((await call('GET', token)).status).toBeGreaterThanOrEqual(401);
      expect((await call('POST', token)).status).toBeGreaterThanOrEqual(401);
    }
    expect(recomputeShippingLedger).not.toHaveBeenCalled();
    expect(readShippingLedger).not.toHaveBeenCalled();
  });

  it('equipe refaz o caixa', async () => {
    expect((await call('POST', 'vendedor')).status).toBe(200);
    expect(recomputeShippingLedger).toHaveBeenCalledTimes(1);
  });

  it('refazer tem teto por minuto: estourou, 429 sem reler os pedidos', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await call('POST', 'vendedor')).status).toBe(429);
    expect(recomputeShippingLedger).not.toHaveBeenCalled();
  });
});
