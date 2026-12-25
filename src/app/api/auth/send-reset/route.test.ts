import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => {
  const fake = await import('@/app/api/__tests__/fakeFirestore');
  return { ...fake.adminModule, adminAuth: { ...fake.adminAuth, getUserByEmail } };
});
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
const verifyRecaptcha = vi.fn(async (..._a: unknown[]) => true);
vi.mock('@/lib/recaptcha', () => ({ verifyRecaptcha }));
const checkAuthStamp = vi.fn(async (..._a: unknown[]) => ({ status: 'ok', email: 'maria@example.com' }));
vi.mock('@/lib/auth/authStamp', () => ({ checkAuthStamp }));
vi.mock('@/lib/auth/accountAlerts', () => ({ alertEmailChangedOutside: vi.fn(async () => {}) }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email', () => ({ sendEmail }));
const getUserByEmail = vi.fn(async (email: string) => {
  if (email !== 'maria@example.com') throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' });
  return { uid: 'cliente1', email, displayName: 'Maria Silva', disabled: false };
});

import { apiReq, paths, resetDb } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';
const { POST, SEND_RESET_MIN_MS } = await import('./route');

/** Roda o POST com relógio falso, avançando até a resposta sair; devolve também quanto tempo ela levou. */
async function timed(body: unknown) {
  const start = Date.now();
  let done = false;
  const p = POST(apiReq('/api/auth/send-reset', { body })).finally(() => {
    done = true;
  });
  while (!done) await vi.advanceTimersByTimeAsync(50);
  return { res: await p, ms: Date.now() - start };
}
const reset = async (body: unknown) => (await timed(body)).res;
const answer = async (body: unknown) => {
  const r = await reset(body);
  return { status: r.status, json: await r.json() };
};

describe('POST /api/auth/send-reset', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(rateLimit).mockResolvedValue(true);
    verifyRecaptcha.mockResolvedValue(true);
    sendEmail.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sem conta, a resposta espera o mesmo piso de tempo de quem tem conta (sem enumeração por tempo)', async () => {
    // O envio com conta demora (Resend): sem o piso, quem não tem conta respondia na hora.
    sendEmail.mockImplementation(() => new Promise(r => setTimeout(() => r({}), 800)));
    const without = await timed({ email: 'ninguem@example.com', recaptchaToken: 't' });
    const withAccount = await timed({ email: 'maria@example.com', recaptchaToken: 't' });
    expect(without.ms).toBeGreaterThanOrEqual(SEND_RESET_MIN_MS);
    expect(withAccount.ms).toBeGreaterThanOrEqual(SEND_RESET_MIN_MS);
    expect(Math.abs(withAccount.ms - without.ms)).toBeLessThanOrEqual(50);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('com conta e sem conta: mesma resposta, e-mail só para quem tem conta', async () => {
    const withAccount = await answer({ email: 'maria@example.com', recaptchaToken: 't' });
    const without = await answer({ email: 'ninguem@example.com', recaptchaToken: 't' });
    expect(without).toEqual(withAccount);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'maria@example.com' });
    expect(paths('password_resets/')).toEqual(['password_resets/maria@example.com']);
  });

  it('falha no envio também responde igual (não revela a conta)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const without = await answer({ email: 'ninguem@example.com' });
    sendEmail.mockRejectedValue(new Error('smtp'));
    expect(await answer({ email: 'maria@example.com' })).toEqual(without);
  });

  it('conta desativada ou e-mail trocado fora do site: mesma resposta, sem link', async () => {
    const without = await answer({ email: 'ninguem@example.com' });
    getUserByEmail.mockResolvedValueOnce({
      uid: 'cliente1',
      email: 'maria@example.com',
      displayName: '',
      disabled: true,
    });
    expect(await answer({ email: 'maria@example.com' })).toEqual(without);
    checkAuthStamp.mockResolvedValueOnce({ status: 'emailChanged', email: 'antigo@example.com' });
    expect(await answer({ email: 'maria@example.com' })).toEqual(without);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(paths('password_resets/')).toEqual([]);
  });

  it('reCAPTCHA reprovado: mesma resposta, sem e-mail', async () => {
    verifyRecaptcha.mockResolvedValue(false);
    expect(await answer({ email: 'maria@example.com' })).toEqual({ status: 200, json: { ok: true } });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('limite por IP: 429', async () => {
    vi.mocked(rateLimit).mockImplementation(async (key: string) => !key.startsWith('send-reset:ip:'));
    expect((await reset({ email: 'maria@example.com' })).status).toBe(429);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('limite por e-mail: silencioso (200), sem e-mail', async () => {
    vi.mocked(rateLimit).mockImplementation(async (key: string) => !key.startsWith('send-reset:email:'));
    expect(await answer({ email: 'maria@example.com' })).toEqual({ status: 200, json: { ok: true } });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
