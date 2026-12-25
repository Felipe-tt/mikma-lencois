import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));

const { POST } = await import('./route');

const EMAIL = 'nina@example.com';
const TOKEN = 'v'.repeat(43);
const WRONG = 'v'.repeat(42) + 'w';

const call = (token: string) =>
  POST(
    new NextRequest('https://mikma.com.br/api/auth/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      body: JSON.stringify({ email: EMAIL, token }),
    }),
  );

describe('POST /api/auth/verify-code', () => {
  beforeEach(() => {
    resetDb();
  });

  it('muitas tentativas erradas com o e-mail de outra pessoa não derrubam o link dela', async () => {
    seed(`email_verifications/${EMAIL}`, {
      email: EMAIL,
      name: 'Nina Prado',
      token: TOKEN,
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
      verified: false,
    });
    for (let i = 0; i < 12; i++) expect((await call(WRONG)).status).toBe(400);
    expect(read(`email_verifications/${EMAIL}`)?.attempts).toBe(12);
    const ok = await call(TOKEN);
    expect(await ok.json()).toEqual({ ok: true, name: 'Nina Prado' });
    expect(read(`email_verifications/${EMAIL}`)?.verified).toBe(true);
  });

  it('link vencido não apaga a confirmação de quem ainda está criando a senha', async () => {
    seed(`email_verifications/${EMAIL}`, {
      email: EMAIL,
      name: 'Nina Prado',
      token: TOKEN,
      expiresAt: Date.now() - 60_000,
      attempts: 0,
      verified: true,
    });
    expect((await call(WRONG)).status).toBe(400);
    expect(read(`email_verifications/${EMAIL}`)?.verified).toBe(true);
  });
});
