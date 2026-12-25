import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { listOrdersByNfeStatus, nfeMarkerSince } = await import('./repository.server');

describe('nfe/repository.server', () => {
  beforeEach(() => resetDb());

  it('marcador da fila: gravado na primeira rodada e lido depois', async () => {
    expect(await nfeMarkerSince(() => 1000)).toBe(1000);
    expect(read('stats/nfe-cron')).toEqual({ marcadorDesde: 1000 });
    expect(await nfeMarkerSince(() => 2000)).toBe(1000);
  });

  it('notas em processamento do ambiente pedido', async () => {
    seed('orders/ord_1111111111111111', { nfe: { status: 'processando' } });
    seed('orders/ord_2222222222222222', { nfe: { status: 'autorizada' } });
    const snap = await listOrdersByNfeStatus('nfe', 'processando', 50);
    expect(snap.docs.map(d => d.id)).toEqual(['ord_1111111111111111']);
  });
});
