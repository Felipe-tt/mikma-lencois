import { beforeEach, describe, expect, it, vi } from 'vitest';

import { signStaffSession, verifyStaffSession, STAFF_SESSION_MAX_AGE_SECONDS } from '@/lib/staff/staffSession';
import { clearStaffSessionRevokedCache, staffSessionRevoked } from '@/lib/staff/staffSessionRevoked';

const now = Math.floor(Date.now() / 1000);
const session = (iat: number) => ({ uid: 'u1', exp: iat + STAFF_SESSION_MAX_AGE_SECONDS, iat });

describe('cookie da equipe depois de sair da equipe', () => {
  beforeEach(() => clearStaffSessionRevokedCache());

  it('sem marca, o cookie vale', async () => {
    expect(await staffSessionRevoked(session(now), async () => null)).toBe(false);
  });

  it('cookie emitido antes da marca perde o valor', async () => {
    expect(await staffSessionRevoked(session(now - 3600), async () => now * 1000)).toBe(true);
  });

  it('cookie emitido depois da marca (novo login) vale', async () => {
    expect(await staffSessionRevoked(session(now), async () => (now - 3600) * 1000)).toBe(false);
  });

  it('cookie antigo, sem iat, usa a validade para achar a emissão', async () => {
    const old = { uid: 'u1', exp: now - 3600 + STAFF_SESSION_MAX_AGE_SECONDS };
    expect(await staffSessionRevoked(old, async () => now * 1000)).toBe(true);
  });

  it('marca sem hora conta como revogada', async () => {
    expect(await staffSessionRevoked(session(now), async () => Number.POSITIVE_INFINITY)).toBe(true);
  });

  it('falha na leitura não barra a equipe', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(
      await staffSessionRevoked(session(now), async () => {
        throw new Error('offline');
      }),
    ).toBe(false);
  });

  it('guarda a leitura por um tempo', async () => {
    const read = vi.fn(async () => null);
    await staffSessionRevoked(session(now), read);
    await staffSessionRevoked(session(now), read);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('o cookie assinado leva a hora de emissão', async () => {
    const token = await signStaffSession({ uid: 'u1', role: 'seller', exp: now + 60, iat: now }, 'segredo-de-teste');
    expect((await verifyStaffSession(token, 'segredo-de-teste'))?.iat).toBe(now);
  });
});
