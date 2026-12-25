import { createHash } from 'node:crypto';

import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/lib/platform/rateLimit';
import { paths, read, resetDb } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
type Outcome = 'pass' | 'challenge' | 'block';
const checkRecaptchaScore = vi.fn(async (..._a: unknown[]): Promise<Outcome> => 'pass');
vi.mock('@/lib/platform/recaptcha', () => ({ checkRecaptchaScore }));
type Check = 'ok' | 'wrong' | 'disabled' | 'unavailable';
const checkPasswordServerSide = vi.fn(async (..._a: unknown[]): Promise<Check> => 'ok');
vi.mock('@/lib/auth/passwordCheck', () => ({ checkPasswordServerSide }));
type Account = { status: 'ok' | 'changed' | 'emailChanged'; uid: string; email: string } | null;
const checkAccountByEmail = vi.fn(async (..._a: unknown[]): Promise<Account> => ({
  status: 'ok',
  uid: 'cliente1',
  email: 'maria@example.com',
}));
vi.mock('@/lib/auth/authStamp', () => ({ checkAccountByEmail }));
const alertEmailChangedOutside = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/auth/accountAlerts', () => ({ alertEmailChangedOutside }));
const unusualLoginPlace = vi.fn(async (..._a: unknown[]) => false);
vi.mock('@/lib/auth/userDevices', () => ({ unusualLoginPlace }));
const triggerHoneytoken = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/platform/honeytoken', async () => ({
  ...(await vi.importActual<object>('@/lib/platform/honeytoken')),
  triggerHoneytoken,
}));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email/send', () => ({ sendEmail }));
const { POST } = await import('./route');

const BODY = { email: 'Maria@Example.com', password: 'senha-certa-123', recaptchaToken: 'tok' };

function login(body: unknown = BODY, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest('https://mikma.com.br/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue(true);
    checkRecaptchaScore.mockResolvedValue('pass');
    checkPasswordServerSide.mockResolvedValue('ok');
    checkAccountByEmail.mockResolvedValue({ status: 'ok', uid: 'cliente1', email: 'maria@example.com' });
    unusualLoginPlace.mockResolvedValue(false);
    sendEmail.mockResolvedValue({});
  });

  it('limite por IP: 429 antes de conferir a senha', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce(false);
    expect((await login()).status).toBe(429);
    expect(vi.mocked(rateLimit).mock.calls[0][0]).toBe('login:ip:203.0.113.7');
    expect(checkPasswordServerSide).not.toHaveBeenCalled();
  });

  it('limite por IP e e-mail (não só pelo e-mail, que travaria a dona da conta): 429', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await login()).status).toBe(429);
    expect(vi.mocked(rateLimit).mock.calls[1][0]).toBe('login:email:203.0.113.7:maria@example.com');
    expect(checkPasswordServerSide).not.toHaveBeenCalled();
  });

  it('corpo inválido: 400', async () => {
    expect((await login({ email: 'nao-e-email', password: 'x' })).status).toBe(400);
    expect((await login('{')).status).toBe(400);
    expect(checkPasswordServerSide).not.toHaveBeenCalled();
  });

  it('reCAPTCHA reprovado: 400 sem conferir a senha', async () => {
    checkRecaptchaScore.mockResolvedValue('block');
    expect((await login()).status).toBe(400);
    expect(checkPasswordServerSide).not.toHaveBeenCalled();
  });

  it('senha errada e e-mail sem conta respondem igual (sem revelar quem tem conta)', async () => {
    checkPasswordServerSide.mockResolvedValue('wrong');
    const wrong = await login();
    const missing = await login({ ...BODY, email: 'ninguem@example.com' });
    expect(wrong.status).toBe(400);
    expect(missing.status).toBe(400);
    expect(await wrong.json()).toEqual(await missing.json());
    expect(paths('login_tickets/')).toEqual([]);
  });

  it('e-mail isca: mesma resposta da senha errada e avisa a equipe', async () => {
    checkPasswordServerSide.mockResolvedValue('wrong');
    const wrong = await (await login()).json();
    const res = await login({ ...BODY, email: 'admin@mikma.com.br' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(wrong);
    expect(triggerHoneytoken).toHaveBeenCalledTimes(1);
  });

  it('senha certa: ticket só para este navegador, guardado só como hash', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.ticket).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    expect(paths('login_tickets/')).toEqual([`login_tickets/${sha256(json.ticket)}`]);
    expect(read(`login_tickets/${sha256(json.ticket)}`)?.emailHash).toBe(sha256('maria@example.com'));
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('senha errada com header de vazamento: não manda e-mail de confirmação para quem não é a dona', async () => {
    checkPasswordServerSide.mockResolvedValue('wrong');
    expect((await login(BODY, { 'exposed-credential-check': '1' })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(paths('login_challenges/')).toEqual([]);
  });

  it('senha vazada e certa: pede confirmação por e-mail, sem ticket e sem o token do link na resposta', async () => {
    const res = await login(BODY, { 'exposed-credential-check': '1' });
    const json = await res.json();
    expect(json).toMatchObject({ ok: false, requiresEmailChallenge: true, email: 'maria@example.com' });
    expect(json.ticket).toBeUndefined();
    const challenge = read('login_challenges/maria@example.com')!;
    expect(challenge).toMatchObject({ reason: 'leaked', confirmed: false, challengeHash: sha256(json.challenge) });
    expect(JSON.stringify(json)).not.toContain(challenge.token as string);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'maria@example.com' });
    expect(paths('login_tickets/')).toEqual([]);
  });

  it('aparelho novo de país incomum: confirmação por e-mail (newplace)', async () => {
    unusualLoginPlace.mockResolvedValue(true);
    const json = await (await login()).json();
    expect(json.requiresEmailChallenge).toBe(true);
    expect(read('login_challenges/maria@example.com')?.reason).toBe('newplace');
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('senha trocada fora do site: confirmação por e-mail (changed)', async () => {
    checkAccountByEmail.mockResolvedValue({ status: 'changed', uid: 'cliente1', email: 'maria@example.com' });
    await login();
    expect(read('login_challenges/maria@example.com')?.reason).toBe('changed');
    expect(unusualLoginPlace).not.toHaveBeenCalled();
  });

  it('e-mail da conta trocado fora do site: 403 travado e avisa o e-mail antigo', async () => {
    checkAccountByEmail.mockResolvedValue({ status: 'emailChanged', uid: 'cliente1', email: 'antigo@example.com' });
    const res = await login();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('account_locked');
    expect(alertEmailChangedOutside).toHaveBeenCalledWith(
      { uid: 'cliente1', email: 'antigo@example.com' },
      'maria@example.com',
    );
    expect(paths('login_tickets/')).toEqual([]);
  });

  it('limite de e-mails de confirmação: 429 sem novo e-mail', async () => {
    vi.mocked(rateLimit).mockImplementation(async (key: string) => !key.startsWith('login-challenge:'));
    expect((await login(BODY, { 'exposed-credential-check': '1' })).status).toBe(429);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('falha ao mandar o e-mail de confirmação: 500', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sendEmail.mockRejectedValue(new Error('smtp'));
    expect((await login(BODY, { 'exposed-credential-check': '1' })).status).toBe(500);
  });

  it('conta desativada: mesma recusa genérica da senha errada, sem ticket', async () => {
    checkPasswordServerSide.mockResolvedValue('wrong');
    const errada = await login();
    checkPasswordServerSide.mockResolvedValue('disabled');
    const res = await login();
    expect(res.status).toBe(errada.status);
    expect(await res.json()).toEqual(await errada.json());
    expect(paths('login_tickets/')).toEqual([]);
  });

  it('não deu para conferir a senha: segue sem ticket; com suspeita, 503', async () => {
    checkPasswordServerSide.mockResolvedValue('unavailable');
    const res = await login();
    expect(await res.json()).toEqual({ ok: true });
    expect(paths('login_tickets/')).toEqual([]);
    checkRecaptchaScore.mockResolvedValue('challenge');
    expect((await login()).status).toBe(503);
  });
});
