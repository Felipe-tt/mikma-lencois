import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

const createUser = vi.fn(async (u: { email: string }) => ({
  uid: 'novo1',
  email: u.email,
  tokensValidAfterTime: new Date().toUTCString(),
  providerData: [],
}));
vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => {
  const fake = await import('@/app/api/__tests__/fakeFirestore');
  return { adminDb: fake.adminDb, adminAuth: { createUser, setCustomUserClaims: vi.fn(async () => undefined) } };
});
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/recaptcha', () => ({ verifyRecaptcha: async () => true }));
vi.mock('@/lib/validation/password', async orig => ({
  ...(await orig<typeof import('@/lib/validation/password')>()),
  checkPassword: async () => ({ ok: true }),
}));
vi.mock('@/lib/auth/authStamp', () => ({ saveAuthStamp: async () => undefined }));
vi.mock('@/lib/auth/loginTicket', () => ({ issueLoginTicket: async () => 'ticket-novo' }));
const esperarRespostaMinima = vi.fn(async (_started: number, _ms: number) => {});
vi.mock('@/lib/respostaMinima', () => ({ esperarRespostaMinima }));

const { POST } = await import('./route');
const { cpfBlindIndex } = await import('@/lib/piiCrypto');

const EMAIL = 'nina@example.com';
const TOKEN = 'v'.repeat(43);

const call = (body: Record<string, unknown>) =>
  POST(
    new NextRequest('https://mikma.com.br/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      body: JSON.stringify({ email: EMAIL, password: 'Senha-Forte-Nina-2026', ...body }),
    }),
  );

describe('POST /api/auth/register', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    // A dona do e-mail clicou no link: confirmado, ainda dentro do prazo.
    seed(`email_verifications/${EMAIL}`, {
      email: EMAIL,
      name: 'Nina Prado',
      token: TOKEN,
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
      verified: true,
    });
  });

  it('cria a conta com o token do link que confirmou o e-mail', async () => {
    const res = await call({ token: TOKEN });
    expect(res.status).toBe(201);
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(read(`email_verifications/${EMAIL}`)).toBeUndefined();
  });

  it('quem só sabe o e-mail confirmado não cria a conta com a própria senha', async () => {
    const semToken = await call({});
    expect(semToken.status).toBe(400);
    const errado = await call({ token: 'v'.repeat(42) + 'w' });
    expect(errado.status).toBe(403);
    expect(createUser).not.toHaveBeenCalled();
    // O link da dona continua valendo.
    expect(read(`email_verifications/${EMAIL}`)?.verified).toBe(true);
    expect((await call({ token: TOKEN })).status).toBe(201);
  });

  it('CPF que já é de outra conta com compra paga: não cria a conta, sem dizer de quem é', async () => {
    vi.stubEnv('PII_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    seed(`cpfDono/${cpfBlindIndex('52998224725')}`, { uid: 'dona' });
    const res = await call({ token: TOKEN, cpf: '529.982.247-25' });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('Este CPF já está em outra conta. Se for seu, fale com a loja pelo WhatsApp.');
    expect(JSON.stringify(body)).not.toContain('dona');
    expect(createUser).not.toHaveBeenCalled();
    // CPF livre: cria, e as duas respostas passam pelo mesmo piso de tempo.
    expect((await call({ token: TOKEN, cpf: '111.444.777-35' })).status).toBe(201);
    expect(esperarRespostaMinima).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });
});
