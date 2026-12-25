import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetDb } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { getOpsSnap, saveOpsRun } = await import('./repository.server');

describe('platform/repository.server', () => {
  beforeEach(() => resetDb());

  it('registro da rotina: a checagem de saúde lê a última rodada', async () => {
    expect((await getOpsSnap('correios-rastreio')).exists).toBe(false);
    await saveOpsRun('correios-rastreio', { lastRunAt: '2026-01-01T00:00:00.000Z', checked: 3 });
    expect((await getOpsSnap('correios-rastreio')).get('lastRunAt')).toBe('2026-01-01T00:00:00.000Z');
  });
});
