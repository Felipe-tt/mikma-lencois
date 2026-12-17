import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
vi.mock('@/lib/piiCrypto', () => ({
  withPii: (p: Record<string, unknown> | undefined) => ({ ...(p ?? {}), cpf: '52998224725', phone: '47999990000' }),
}));
vi.mock('@/lib/savedCards', () => ({ exportSavedCards: async () => [{ brand: 'visa', last4: '4242' }] }));

import { apiReq, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';
const { GET } = await import('./route');

const exportData = (token: string | null = 'cliente') => GET(apiReq('/api/user/export', { method: 'GET', token }));

describe('GET /api/user/export', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockResolvedValue(true);
    seed('users/cliente1', { name: 'Maria', passwordHash: 'h', cpfEnc: 'x', phoneEnc: 'y', cpfHash: 'z' });
    seed('orders/meu', { userId: 'cliente1', totalCents: 100, cpfHash: 'h', delivery: { carrier: 'correios_sedex', priceCents: 2000, realPriceCents: 1500 } });
    seed('orders/alheio', { userId: 'cliente2', totalCents: 999 });
    seed('reviews/r1', { userId: 'cliente1', rating: 5 });
    seed('reviews/r2', { userId: 'cliente2', rating: 1 });
    seed('passkeys/pk1', { uid: 'cliente1', name: 'Celular', publicKey: 'segredo', createdAt: 'c' });
  });

  it('sem login: 401', async () => {
    expect((await exportData(null)).status).toBe(401);
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await exportData()).status).toBe(403);
  });

  it('acima do limite: 429', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await exportData()).status).toBe(429);
  });

  it('só os dados da própria conta, sem campos internos', async () => {
    const res = await exportData();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="meus-dados-\d+\.json"$/);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const data = await res.json();
    expect(data.user).toEqual({ uid: 'cliente1', name: 'Maria', cpf: '52998224725', phone: '47999990000' });
    expect(data.orders.map((o: { id: string }) => o.id)).toEqual(['meu']);
    expect(data.orders[0].delivery).toEqual({ carrier: 'correios_sedex', priceCents: 2000 });
    expect(data.orders[0]).not.toHaveProperty('cpfHash');
    expect(data.reviews).toEqual([{ id: 'r1', userId: 'cliente1', rating: 5 }]);
    expect(data.passkeys).toEqual([{ name: 'Celular', createdAt: 'c' }]);
    expect(data.savedCards).toEqual([{ brand: 'visa', last4: '4242' }]);
    expect(JSON.stringify(data)).not.toContain('cliente2');
  });
});
