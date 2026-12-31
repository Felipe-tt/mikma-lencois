import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const status = vi.fn();
const queue = vi.fn();
const session = vi.fn();
const revoked = vi.fn();
vi.mock('@/lib/platform/repository.server', () => ({
  getMaintenanceStatusSnap: async () => ({ data: () => status() }),
  getMaintenanceQueueSnap: async () => ({ data: () => queue() }),
}));
vi.mock('@/lib/staff/staffSession', () => ({
  STAFF_SESSION_COOKIE: 'staff',
  verifyStaffSession: async () => session(),
}));
vi.mock('@/lib/staff/staffSessionRevoked', () => ({ staffSessionRevoked: async () => revoked() }));

const { storeClosedFor } = await import('./maintenanceAccess.server');
const req = (cookie?: string) => new NextRequest('https://x.test/api', { headers: cookie ? { cookie } : {} });

describe('storeClosedFor', () => {
  beforeEach(() => {
    vi.stubEnv('STAFF_SESSION_SECRET', 'segredo');
    status.mockReturnValue({ active: true });
    queue.mockReturnValue(undefined);
    session.mockReturnValue(null);
    revoked.mockReturnValue(false);
  });

  it('site aberto não fecha para ninguém', async () => {
    status.mockReturnValue(undefined);
    expect(await storeClosedFor(req(), '1.1.1.1')).toBe(false);
  });

  it('site fechado: barra o cliente, passa quem foi liberado', async () => {
    expect(await storeClosedFor(req(), '1.1.1.1')).toBe(true);
    queue.mockReturnValue({ released: true });
    expect(await storeClosedFor(req(), '1.1.1.1')).toBe(false);
  });

  it('a equipe passa; quem saiu dela, não', async () => {
    session.mockReturnValue({ uid: 'v' });
    expect(await storeClosedFor(req('staff=x'), '1.1.1.1')).toBe(false);
    revoked.mockReturnValue(true);
    expect(await storeClosedFor(req('staff=x'), '1.1.1.1')).toBe(true);
  });
});
