import type { Firestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TOKENS, adminAuth, adminDb, paths, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email', () => ({ sendEmail, emailEnabled: () => true }));

const { issueLoginTicket } = await import('@/lib/auth/loginTicket');
const { DEVICE_COOKIE } = await import('@/lib/staffDevices');
const { POST } = await import('./route');

const db = adminDb as unknown as Firestore;
const DEVICE = 'aparelho-conhecido-0123456789';

function trust(token: string | null, ticket?: string, cookie?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = `${DEVICE_COOKIE}=${cookie}`;
  return POST(
    new NextRequest('https://mikma.com.br/api/auth/trust', {
      method: 'POST',
      headers,
      body: JSON.stringify(ticket ? { ticket } : {}),
    }),
  );
}

let authTime = 0;

describe('POST /api/auth/trust', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
    authTime = Math.floor(Date.now() / 1000);
    TOKENS.senha = {
      uid: 'cliente1',
      email: 'maria@example.com',
      auth_time: authTime,
      firebase: { sign_in_provider: 'password' },
    };
    vi.mocked(adminAuth.getUser).mockImplementation(
      async (uid: string) =>
        ({ uid, email: `${uid}@example.com`, metadata: { creationTime: '2025-01-01T00:00:00Z' } }) as never,
    );
    // A conta já entrou por outro aparelho: o deste login é novo.
    seed('userDevices/cliente1', {
      devices: [
        { id: 'outro', label: 'Outro', firstSeen: new Date().toISOString(), lastSeen: new Date().toISOString() },
      ],
    });
  });

  it('sem login: 401', async () => {
    expect((await trust(null)).status).toBe(401);
  });

  it('acima do limite: 429', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await trust('senha')).status).toBe(429);
  });

  it('senha sem ticket (entrou direto no Firebase): não é confiável e não registra aparelho', async () => {
    const res = await trust('senha');
    expect(await res.json()).toEqual({ trusted: false });
    expect(paths('trusted_logins/')).toEqual([]);
    expect(res.cookies.get(DEVICE_COOKIE)).toBeUndefined();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('ticket certo: login confiável, ticket gasto e aviso de aparelho novo para a dona', async () => {
    const ticket = await issueLoginTicket(db, 'maria@example.com', Date.now() - 5_000);
    const res = await trust('senha', ticket);
    expect(await res.json()).toEqual({ trusted: true });
    expect(read(`trusted_logins/cliente1_${authTime}`)).toBeDefined();
    expect(paths('login_tickets/')).toEqual([]);
    expect(res.cookies.get(DEVICE_COOKIE)?.value).toMatch(/^[A-Za-z0-9_-]{20,64}$/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'maria@example.com' });
  });

  it('ticket de outro e-mail: não vale', async () => {
    const ticket = await issueLoginTicket(db, 'outra@example.com', Date.now() - 5_000);
    expect(await (await trust('senha', ticket)).json()).toEqual({ trusted: false });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('ticket já usado não vale para outro login', async () => {
    const ticket = await issueLoginTicket(db, 'maria@example.com', Date.now() - 5_000);
    expect(await (await trust('senha', ticket)).json()).toEqual({ trusted: true });
    TOKENS.senha = { ...TOKENS.senha, auth_time: authTime + 1 };
    expect(await (await trust('senha', ticket)).json()).toEqual({ trusted: false });
  });

  it('aparelho conhecido: confiável sem e-mail', async () => {
    const ticket = await issueLoginTicket(db, 'maria@example.com', Date.now() - 5_000);
    // Registra o aparelho uma vez (gera o aviso), depois entra de novo por ele.
    await trust('senha', ticket, DEVICE);
    sendEmail.mockClear();
    TOKENS.senha = { ...TOKENS.senha, auth_time: authTime + 1 };
    const again = await issueLoginTicket(db, 'maria@example.com', Date.now() - 1_000);
    expect(await (await trust('senha', again, DEVICE)).json()).toEqual({ trusted: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('limite de avisos de aparelho novo: login vale, e-mail não sai', async () => {
    vi.mocked(rateLimit).mockImplementation(async (key: string) => !key.startsWith('new-device-alert:'));
    const ticket = await issueLoginTicket(db, 'maria@example.com', Date.now() - 5_000);
    expect(await (await trust('senha', ticket)).json()).toEqual({ trusted: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('falha no e-mail de aviso não derruba o login', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sendEmail.mockRejectedValueOnce(new Error('smtp'));
    const ticket = await issueLoginTicket(db, 'maria@example.com', Date.now() - 5_000);
    const res = await trust('senha', ticket);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ trusted: true });
  });

  it('equipe com segunda etapa: confiável sem ticket e sem o aviso de cliente', async () => {
    const res = await trust('admin');
    expect(await res.json()).toEqual({ trusted: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
