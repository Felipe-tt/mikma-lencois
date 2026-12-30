import type { IdTokenResult } from 'firebase/auth';
import { describe, expect, it, vi } from 'vitest';

import { accountToken } from './accountToken';

const NOW = Date.parse('2026-12-30T12:00:00Z');
const token = (minutesAgo: number, claims: Record<string, unknown> = {}, id = 'guardado') =>
  ({ token: id, claims, issuedAtTime: new Date(NOW - minutesAgo * 60_000).toUTCString() }) as unknown as IdTokenResult;

function userWith(saved: IdTokenResult, renew: () => Promise<IdTokenResult> = async () => token(0, {}, 'novo')) {
  return { getIdTokenResult: vi.fn((force?: boolean) => (force ? renew() : Promise.resolve(saved))) };
}

describe('accountToken', () => {
  it('comprador com login renovado há pouco não espera o servidor', async () => {
    const user = userWith(token(3));
    expect((await accountToken(user, '/checkout', NOW)).token).toBe('guardado');
    expect(user.getIdTokenResult).not.toHaveBeenCalledWith(true);
  });

  it.each([
    ['login antigo', token(11), '/checkout'],
    ['relógio do aparelho atrasado', token(-5), '/checkout'],
    ['vendedor', token(1, { role: 'seller' }), '/'],
    ['admin', token(1, { role: 'admin' }), '/'],
    ['comprador abrindo o painel (pode ter virado equipe)', token(1), '/painel/pedidos'],
  ])('renova: %s', async (_, saved, path) => {
    expect((await accountToken(userWith(saved), path, NOW)).token).toBe('novo');
  });

  it('sem internet, usa o login guardado', async () => {
    const user = userWith(token(30), () => Promise.reject(new Error('auth/network-request-failed')));
    expect((await accountToken(user, '/conta', NOW)).token).toBe('guardado');
  });
});
