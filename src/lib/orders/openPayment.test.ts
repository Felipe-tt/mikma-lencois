import type { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { openPayment } from './openPayment';

const verifyIdToken = vi.fn();
const rateLimit = vi.fn(async () => true);
const getPauseNoticeNow = vi.fn(async () => null as string | null);
const storeClosed = vi.fn(() => false);
const abacatePayKey = vi.fn((_sandbox: boolean) => 'key' as string | undefined);

vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: { verifyIdToken: (...a: unknown[]) => verifyIdToken(...a) },
  adminDb: {},
}));
vi.mock('@/lib/platform/rateLimit', () => ({
  rateLimit: (...a: unknown[]) => rateLimit(...(a as [])),
  rateLimitRetryAfter: () => 60_000,
}));
vi.mock('@/lib/settings/settings', () => ({
  getSettingsNow: async () => ({ settings: { abacatePaySandboxMode: true }, pausedNotice: await getPauseNoticeNow() }),
}));
vi.mock('@/lib/auth/guestGuard', () => ({ guardGuestPayment: async () => null }));
vi.mock('@/lib/auth/loginTicket', () => ({ requireTrustedLogin: async () => null }));
vi.mock('@/lib/payments/abacatepayApi', () => ({ abacatePayKey: (s: boolean) => abacatePayKey(s) }));
vi.mock('@/lib/platform/maintenanceAccess.server', () => ({
  MAINTENANCE_PAY_ERROR: 'Fechada.',
  storeClosedFor: async () => storeClosed(),
}));
vi.mock('@/lib/platform/piiCrypto', () => ({ withPii: (d: unknown) => d ?? {} }));

const LIMITS = { name: 'pix', perIpPerHour: 20, perUserPerHour: 5 } as const;
const req = (auth?: string) =>
  new NextRequest('https://mikma.com.br/api/payment/create-pix', {
    method: 'POST',
    headers: auth ? { Authorization: auth } : {},
  });

describe('openPayment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyIdToken.mockResolvedValue({ uid: 'u1' });
  });

  it('sem token responde 401', async () => {
    const res = await openPayment(req(), '1.2.3.4', LIMITS);
    expect((res as NextResponse).status).toBe(401);
  });

  it('token vencido ou revogado responde 401, não 500', async () => {
    verifyIdToken.mockRejectedValue(new Error('auth/id-token-revoked'));
    const res = await openPayment(req('Bearer x'), '1.2.3.4', LIMITS);
    expect((res as NextResponse).status).toBe(401);
  });

  it('limite por conta usa o nome da rota', async () => {
    rateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const res = await openPayment(req('Bearer x'), '1.2.3.4', LIMITS);
    expect((res as NextResponse).status).toBe(429);
    expect(rateLimit).toHaveBeenLastCalledWith('pix:uid:u1', 5, 3_600_000);
  });

  it('vendas pausadas respondem 503', async () => {
    getPauseNoticeNow.mockResolvedValueOnce('Voltamos segunda.');
    const res = await openPayment(req('Bearer x'), '1.2.3.4', LIMITS);
    expect((res as NextResponse).status).toBe(503);
  });

  it('site fechado para manutenção responde 503: ninguém é cobrado', async () => {
    storeClosed.mockReturnValueOnce(true);
    const res = (await openPayment(req('Bearer x'), '1.2.3.4', LIMITS)) as NextResponse;
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('maintenance');
  });

  it('sem chave da AbacatePay responde 500', async () => {
    abacatePayKey.mockReturnValueOnce(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await openPayment(req('Bearer x'), '1.2.3.4', LIMITS);
    expect((res as NextResponse).status).toBe(500);
  });

  it('tudo certo devolve conta, configurações e chave do sandbox', async () => {
    const res = await openPayment(req('Bearer x'), '1.2.3.4', LIMITS);
    expect(res).toMatchObject({ uid: 'u1', abacateSandbox: true, abacateKey: 'key' });
    expect(abacatePayKey).toHaveBeenCalledWith(true);
  });
});
