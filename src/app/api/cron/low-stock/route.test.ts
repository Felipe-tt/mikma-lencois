import { NextRequest } from 'next/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { seed, read, resetDb, FakeDocRef } from '@/test/fakeFirestore';

import { GET } from './route';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/honeytoken', () => ({ ensureHoneyDoc: async () => {} }));
const notifySeller = vi.fn(async (_p: { title: string; body: string }) => {});
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: (p: { title: string; body: string }) => notifySeller(p) }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: async () => {} }));

const req = () =>
  new NextRequest('https://mikma.com.br/api/cron/low-stock', { headers: { 'x-cron-secret': 'segredo' } });
const inv = (sku: string, quantity: number) =>
  seed(`inventory/${sku}`, {
    productId: 'p1',
    sku,
    quantity,
    reserved: 0,
    lowStockThreshold: 2,
    variant: { size: 'casal' },
  });

describe('cron low-stock', () => {
  beforeEach(() => {
    resetDb();
    notifySeller.mockClear();
    process.env.CRON_SECRET = 'segredo';
    // 12h em Brasília: fora do horário silencioso.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T15:00:00Z'));
    seed('products/p1', { name: 'Jogo Percal', active: true });
  });
  afterEach(() => vi.useRealTimers());

  it('avisa só quem mudou de situação e lê stockAlerts uma vez, não por SKU', async () => {
    inv('novo', 1); // baixo, sem alerta: avisa
    inv('piorou', 0); // era baixo, zerou: avisa
    inv('melhorou', 1); // era zerado, ficou baixo: só atualiza
    inv('igual', 0); // continua zerado: nada
    inv('ok', 10); // saudável com alerta antigo: limpa
    seed('stockAlerts/piorou', { level: 'low' });
    seed('stockAlerts/melhorou', { level: 'zero' });
    seed('stockAlerts/igual', { level: 'zero' });
    seed('stockAlerts/ok', { level: 'low' });

    const docGet = vi.spyOn(FakeDocRef.prototype, 'get');
    const res = await GET(req());
    const body = await res.json();
    const alertGets = docGet.mock.contexts.filter(r => (r as FakeDocRef).path.startsWith('stockAlerts/'));
    docGet.mockRestore();

    expect(alertGets).toHaveLength(0);
    expect(body).toMatchObject({ checked: 5, low: 4, notified: 2, recovered: 1, errors: 0 });
    expect(notifySeller).toHaveBeenCalledTimes(1);
    expect(notifySeller.mock.calls[0][0].title).toBe('Estoque: 1 zerou, 1 ficou baixo');
    expect(read('stockAlerts/novo')).toMatchObject({ level: 'low' });
    expect(read('stockAlerts/piorou')).toMatchObject({ level: 'zero' });
    expect(read('stockAlerts/melhorou')).toMatchObject({ level: 'low' });
    expect(read('stockAlerts/igual')).toEqual({ level: 'zero' });
    expect(read('stockAlerts/ok')).toBeUndefined();
  });

  it('produto escondido do site: o alerta antigo sai do Início', async () => {
    seed('products/p1', { name: 'Jogo Percal', active: false });
    inv('parou', 0);
    seed('stockAlerts/parou', { level: 'zero' });
    await GET(req());
    expect(read('stockAlerts/parou')).toBeUndefined();
    expect(notifySeller).not.toHaveBeenCalled();
  });
});
