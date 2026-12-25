import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let passkeys: unknown[] = [];
vi.mock('@/lib/passkeys', () => ({ listPasskeys: async () => passkeys, deviceLabel: () => 'Chrome no Windows' }));
vi.mock('@/lib/adminEmails', () => ({ adminEmails: async () => ['dona@example.com'] }));
const sendEmail = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email', () => ({ sendEmail }));

import { TOKENS, adminAuth, apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { POST } = await import('./route');
const { verifyAuth } = await import('@/lib/security');
const { clearTotpCache } = await import('@/lib/staffTotp');

const BEFORE = '2026-11-01T10:00:00Z';
const AFTER = '2027-01-05T10:00:00Z';

interface Fake {
  claims: Record<string, unknown>;
  factors: Array<{ uid: string; factorId: string; enrollmentTime: string }>;
}
let user: Fake;
const auth = adminAuth as typeof adminAuth & { setCustomUserClaims: ReturnType<typeof vi.fn> };
auth.setCustomUserClaims = vi.fn(async (_uid: string, claims: Record<string, unknown>) => {
  user.claims = claims;
});
auth.getUser.mockImplementation(
  async (uid: string) =>
    ({
      uid,
      email: `${uid}@example.com`,
      customClaims: user.claims,
      multiFactor: { enrolledFactors: user.factors },
    }) as never,
);

/** Token de senha + TOTP do fator `id` (o claim mfaOk é o que o token trouxe). */
function totpToken(name: string, id: string, mfaOk?: string[]) {
  TOKENS[name] = {
    uid: 'v1',
    role: 'seller',
    email: 'v1@example.com',
    ...(mfaOk ? { mfaOk } : {}),
    firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: id },
  };
}
TOKENS['v1-passkey'] = {
  uid: 'v1',
  role: 'seller',
  email: 'v1@example.com',
  passkey: true,
  firebase: { sign_in_provider: 'custom' },
};
TOKENS['v1-senha'] = { uid: 'v1', role: 'seller', email: 'v1@example.com', firebase: { sign_in_provider: 'password' } };

const post = (token: string, body: unknown) => POST(apiReq('/api/auth/totp', { token, body }));
const staffCall = (token: string) => verifyAuth(apiReq('/api/painel/x', { token }), { roles: ['seller', 'admin'] });

describe('app autenticador aprovado da equipe', () => {
  beforeEach(() => {
    // Depois da data de corte (TOTP_CUTOFF_MS), para "agora" não contar como antigo.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-10T12:00:00Z'));
    resetDb();
    clearTotpCache();
    sendEmail.mockClear();
    auth.setCustomUserClaims.mockClear();
    passkeys = [];
    user = { claims: { role: 'seller' }, factors: [] };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('TOTP cadastrado pelo SDK por quem tem só a senha (conta com passkey) não vale e gera alerta uma vez', async () => {
    passkeys = [{ id: 'pk1' }];
    user.factors = [{ uid: 'intruso', factorId: 'totp', enrollmentTime: AFTER }];
    totpToken('intruso', 'intruso');

    const r = await staffCall('intruso');
    expect(r.ok).toBe(false);
    expect(auth.setCustomUserClaims).not.toHaveBeenCalled();
    // Alerta para a pessoa e para os admins, um e-mail cada.
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(read('staffMfa/v1')?.alerted).toEqual(['intruso']);

    // Pela rota de aprovação também não passa, e não repete o e-mail.
    clearTotpCache();
    const res = await post('intruso', { step: 'approve', factorId: 'intruso' });
    expect(res.status).toBe(403);
    expect((await post('intruso', { step: 'sync' }).then(x => x.json())).approved).toBe(false);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('intenção só com a segunda etapa: a senha sozinha não abre', async () => {
    expect((await post('v1-senha', { step: 'intent' })).status).toBe(403);
    totpToken('intruso', 'intruso');
    user.factors = [{ uid: 'intruso', factorId: 'totp', enrollmentTime: AFTER }];
    passkeys = [{ id: 'pk1' }];
    expect((await post('intruso', { step: 'intent' })).status).toBe(403);
    expect(read('staffMfa/v1')?.intentAt).toBeUndefined();
  });

  it('cadastro pelo painel numa sessão com passkey: aprova o fator novo e consome a intenção', async () => {
    passkeys = [{ id: 'pk1' }];
    expect((await post('v1-passkey', { step: 'intent' })).status).toBe(200);
    user.factors = [{ uid: 'novo', factorId: 'totp', enrollmentTime: new Date().toISOString() }];
    totpToken('pos-enroll', 'novo');

    expect((await post('pos-enroll', { step: 'approve', factorId: 'novo' })).status).toBe(200);
    expect(user.claims).toEqual({ role: 'seller', mfaOk: ['novo'] });
    expect(read('staffMfa/v1')?.intentAt).toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(2);

    // Token renovado traz o claim e vale direto, sem consultar o Auth.
    totpToken('renovado', 'novo', ['novo']);
    auth.getUser.mockClear();
    expect((await staffCall('renovado')).ok).toBe(true);
    expect(auth.getUser).not.toHaveBeenCalled();

    // A intenção vale para um fator só.
    user.factors.push({ uid: 'outro', factorId: 'totp', enrollmentTime: new Date().toISOString() });
    expect((await post('pos-enroll', { step: 'approve', factorId: 'outro' })).status).toBe(403);
  });

  it('intenção vencida ou fator cadastrado antes dela não aprovam', async () => {
    passkeys = [{ id: 'pk1' }];
    seed('staffMfa/v1', { intentAt: Date.now() - 20 * 60_000 });
    user.factors = [{ uid: 'novo', factorId: 'totp', enrollmentTime: new Date().toISOString() }];
    totpToken('pos-enroll', 'novo');
    expect((await post('pos-enroll', { step: 'approve', factorId: 'novo' })).status).toBe(403);

    seed('staffMfa/v1', { intentAt: Date.now() });
    user.factors = [
      { uid: 'velho', factorId: 'totp', enrollmentTime: new Date(Date.now() - 10 * 60_000).toISOString() },
    ];
    totpToken('velho', 'velho');
    expect((await post('velho', { step: 'approve', factorId: 'velho' })).status).toBe(403);
  });

  it('primeiro fator da conta (sem passkey nem TOTP aprovado) é livre, como a primeira passkey', async () => {
    user.factors = [{ uid: 'primeiro', factorId: 'totp', enrollmentTime: AFTER }];
    totpToken('primeiro', 'primeiro');
    expect((await post('primeiro', { step: 'approve', factorId: 'primeiro' })).status).toBe(200);
    expect(user.claims.mfaOk).toEqual(['primeiro']);

    // Com um aprovado, o segundo fator já não é livre.
    user.factors.push({ uid: 'segundo', factorId: 'totp', enrollmentTime: AFTER });
    totpToken('segundo', 'segundo');
    expect((await staffCall('segundo')).ok).toBe(false);
  });

  it('TOTP de antes da data de corte continua valendo e entra no claim (sem e-mail)', async () => {
    passkeys = [{ id: 'pk1' }];
    user.claims = { role: 'seller', extra: 1 };
    user.factors = [{ uid: 'antigo', factorId: 'totp', enrollmentTime: BEFORE }];
    totpToken('antigo', 'antigo');

    expect((await post('antigo', { step: 'sync' }).then(x => x.json())).approved).toBe(true);
    expect(user.claims).toEqual({ role: 'seller', extra: 1, mfaOk: ['antigo'] });
    expect(sendEmail).not.toHaveBeenCalled();
    // verifyAuth também aceita o token velho (sem o claim), pelo cache.
    auth.getUser.mockClear();
    expect((await staffCall('antigo')).ok).toBe(true);
    expect(auth.getUser).not.toHaveBeenCalled();
  });

  it('cache: recusa repetida não consulta o Auth a cada request', async () => {
    passkeys = [{ id: 'pk1' }];
    user.factors = [{ uid: 'intruso', factorId: 'totp', enrollmentTime: AFTER }];
    totpToken('intruso', 'intruso');
    auth.getUser.mockClear();
    for (let i = 0; i < 5; i++) expect((await staffCall('intruso')).ok).toBe(false);
    expect(auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('aprovar limpa do claim fatores que já foram desligados', async () => {
    user.claims = { role: 'seller', mfaOk: ['desligado'] };
    seed('staffMfa/v1', { intentAt: Date.now() });
    user.factors = [{ uid: 'novo', factorId: 'totp', enrollmentTime: new Date().toISOString() }];
    totpToken('pos-enroll', 'novo');
    expect((await post('pos-enroll', { step: 'approve', factorId: 'novo' })).status).toBe(200);
    expect(user.claims.mfaOk).toEqual(['novo']);
  });

  it('pedido inválido', async () => {
    expect((await post('v1-passkey', { step: 'approve', factorId: '../x' })).status).toBe(400);
    expect((await post('v1-passkey', { step: 'nada' })).status).toBe(400);
  });
});
