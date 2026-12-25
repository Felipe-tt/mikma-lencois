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
  emailOptOutMac: (label: string, value: string) => `mac-${label}-${value}`,
}));
vi.mock('@/lib/savedCards', () => ({ exportSavedCards: async () => [{ brand: 'visa', last4: '4242' }] }));

import { apiReq, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';
import { adminAuth } from '@/lib/firebase/admin';
const { GET } = await import('./route');

const exportData = (token: string | null = 'cliente') => GET(apiReq('/api/user/export', { method: 'GET', token }));

describe('GET /api/user/export', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockResolvedValue(true);
    vi.mocked(adminAuth.getUser).mockResolvedValue({
      uid: 'cliente1',
      email: 'cliente1@example.com',
      emailVerified: true,
    } as never);
    seed('users/cliente1', { name: 'Maria', passwordHash: 'h', cpfEnc: 'x', phoneEnc: 'y', cpfHash: 'z' });
    seed('orders/meu', {
      userId: 'cliente1',
      totalCents: 100,
      cpfHash: 'h',
      addressKey: 'k',
      delivery: {
        carrier: 'uber_direct',
        priceCents: 2000,
        realPriceCents: 1500,
        shippingCostCents: 1400,
        uberFinalFeeCents: 1450,
        uberFeeCheckedFor: 'd1',
        uberQuoteId: 'q',
        uberCanceledRides: [{ id: 'd0', at: 'a' }],
        uberRefundRequests: [
          { deliveryId: 'd1', reason: 'x', amountCents: 300, at: 'a', by: 'Equipe', ok: true, message: '' },
        ],
        uberRefunds: [{ id: 'r', at: 'a', uberCents: 1, partnerCents: 2, reasons: [] }],
        uberReturn: {
          id: 'v1',
          fromDeliveryId: 'd1',
          status: 'delivered',
          startedAt: 's',
          feeCents: 900,
          fromFeeCents: 1450,
          fromShippingCostCents: 1400,
        },
      },
    });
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
    expect(data.orders[0].delivery).toEqual({
      carrier: 'uber_direct',
      priceCents: 2000,
      uberReturn: { id: 'v1', fromDeliveryId: 'd1', status: 'delivered', startedAt: 's' },
    });
    expect(data.orders[0]).not.toHaveProperty('cpfHash');
    expect(data.orders[0]).not.toHaveProperty('addressKey');
    expect(data.reviews).toEqual([{ id: 'r1', userId: 'cliente1', rating: 5 }]);
    expect(data.passkeys).toEqual([{ name: 'Celular', createdAt: 'c' }]);
    expect(data.savedCards).toEqual([{ brand: 'visa', last4: '4242' }]);
    expect(JSON.stringify(data)).not.toContain('cliente2');
    expect(data.emailOptOut).toBeNull();
  });

  it('inclui o descadastro dos e-mails não essenciais, sem o código', async () => {
    seed('emailOptOuts/mac-id-cliente1@example.com', { createdAt: '2026-12-10T12:00:00.000Z' });
    seed('emailOptOuts/mac-id-cliente2@example.com', { createdAt: '2026-12-11T12:00:00.000Z' });
    const data = await (await exportData()).json();
    expect(data.emailOptOut).toEqual({ optedOut: true, since: '2026-12-10T12:00:00.000Z' });
    expect(JSON.stringify(data)).not.toContain('mac-id');
  });

  it('e-mail não confirmado: nada do que é guardado pelo e-mail (atendimento, avise-me, descadastro)', async () => {
    vi.mocked(adminAuth.getUser).mockResolvedValue({
      uid: 'cliente1',
      email: 'cliente1@example.com',
      emailVerified: false,
    } as never);
    seed('restockRequests/a1', { email: 'cliente1@example.com', productId: 'p1' });
    seed('emailOptOuts/mac-id-cliente1@example.com', { createdAt: '2026-12-10T12:00:00.000Z' });
    const data = await (await exportData()).json();
    expect(data.restockRequests).toEqual([]);
    expect(data.supportMessages).toEqual([]);
    expect(data.emailOptOut).toBeNull();
  });

  it('e-mail confirmado: inclui os avise-me do e-mail', async () => {
    seed('restockRequests/a1', { email: 'cliente1@example.com', productId: 'p1' });
    const data = await (await exportData()).json();
    expect(data.restockRequests).toEqual([{ id: 'a1', email: 'cliente1@example.com', productId: 'p1' }]);
  });

  it('inclui os aparelhos e países de onde a conta entrou, sem o código do aparelho', async () => {
    seed('userDevices/cliente1', {
      devices: [{ id: 'hashdoaparelho', label: 'Android · Chrome', firstSeen: 'f', lastSeen: 'l' }],
      countries: ['BR'],
    });
    const data = await (await exportData()).json();
    expect(data.loginDevices).toEqual({
      devices: [{ label: 'Android · Chrome', firstSeen: 'f', lastSeen: 'l' }],
      countries: ['BR'],
    });
    expect(JSON.stringify(data)).not.toContain('hashdoaparelho');
  });
});
