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

describe('platform/repository.server: manutenção', () => {
  beforeEach(() => resetDb());

  it('fila: entra, libera todos e limpa', async () => {
    const m = await import('./repository.server');
    await m.mergeMaintenanceStatus({ active: true });
    expect((await m.getMaintenanceStatusSnap()).get('active')).toBe(true);
    await m.setMaintenanceQueueEntry('a', { released: false, enteredAt: '1' });
    await m.setMaintenanceQueueEntry('b', { released: false, enteredAt: '2' });
    await m.updateMaintenanceQueueEntry('a', { lastSeenAt: '3' });
    expect((await m.listMaintenanceQueue()).docs.map(d => d.id).sort()).toEqual(['a', 'b']);
    await m.releaseMaintenanceQueue('Equipe');
    expect((await m.getMaintenanceQueueSnap('a')).data()).toMatchObject({ released: true, releasedBy: 'Equipe' });
    await m.clearMaintenanceQueue();
    expect((await m.listMaintenanceQueue()).size).toBe(0);
  });
});
