import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/staffName', () => ({ staffName: async () => 'Ana' }));
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { apiReq, read, resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { POST } = await import('./route');

const toggle = (body: object) =>
  POST(apiReq('/api/maintenance', { token: 'vendedor', body: { action: 'toggle', ...body } }));

describe('POST /api/maintenance toggle', () => {
  beforeEach(() => resetDb());

  it('"Ligar" com a manutenção já ligada por outra pessoa continua ligada', async () => {
    seed('maintenance/status', { active: true });
    const res = await toggle({ active: true });
    expect(await res.json()).toEqual({ active: true });
    expect(read('maintenance/status')?.active).toBe(true);
  });

  it('"Reabrir" desliga', async () => {
    seed('maintenance/status', { active: true });
    await toggle({ active: false });
    expect(read('maintenance/status')?.active).toBe(false);
  });

  it('sem estado desejado ainda inverte (cliente antigo)', async () => {
    seed('maintenance/status', { active: false });
    await toggle({});
    expect(read('maintenance/status')?.active).toBe(true);
  });
});
