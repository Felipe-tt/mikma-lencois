/**
 * Rotinas sem teste próprio: só o agendador (x-cron-secret) dispara o
 * trabalho, e a saúde do servidor nunca devolve o valor de um segredo.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => ({
  ...(await import('@/test/fakeFirestore')).adminModule,
  getAdminAppCheck: () => ({ createToken: async () => ({ token: 't' }) }),
}));
const runRetention = vi.fn(async (..._a: unknown[]) => ({ removed: 0 }));
vi.mock('@/lib/platform/retention', () => ({ runRetention }));
vi.mock('@/lib/platform/storageFiles', () => ({ storageFiles: () => ({}) }));
const archiveInventoryHistory = vi.fn(async (..._a: unknown[]) => 0);
vi.mock('@/lib/inventory/inventoryHistoryArchive', () => ({ archiveInventoryHistory }));
vi.mock('@/lib/shipping/uberProof', () => ({ retryPendingUberProofs: vi.fn(async () => 0) }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ recomputeShippingLedger: vi.fn(async () => {}) }));
const notifyRestockRequests = vi.fn(async () => ({ sent: 0 }));
vi.mock('@/lib/inventory/restockRequests', () => ({ notifyRestockRequests }));
const confirmPendingReturns = vi.fn(async () => ({ enviados: 1, erros: 0 }));
vi.mock('@/lib/returns/notifyCustomer', () => ({ confirmPendingReturns }));
vi.mock('@/lib/orders/orderEmail.server', () => ({ retryOrderEmails: vi.fn(async () => ({ enviados: 0, erros: 0 })) }));
vi.mock('@/lib/returns/pixRefundCheck', () => ({
  checkRecentPixRefunds: async () => ({ conferidos: 0, recusados: 0 }),
}));
const sendReviewReminders = vi.fn(async () => ({ sent: 0 }));
vi.mock('@/lib/catalog/reviewReminders', () => ({ sendReviewReminders }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: vi.fn(async () => ({})) }));
vi.mock('@/lib/nfe/config', () => ({ nfeConfigFrom: () => ({}) }));
const runAccounting = vi.fn(async (..._a: unknown[]) => 'nada');
vi.mock('@/lib/nfe/accounting', () => ({ runAccounting }));
vi.mock('@/lib/auth/passwordCheck', () => ({ checkPasswordServerSide: vi.fn(async () => 'wrong') }));
vi.mock('@/lib/shipping/correiosContract', () => ({ checkCorreiosContract: vi.fn() }));
const retention = await import('@/app/api/cron/retention/route');
const restock = await import('@/app/api/cron/restock-requests/route');
const reviews = await import('@/app/api/cron/review-reminders/route');
const accounting = await import('@/app/api/cron/nfe-contabilidade/route');
const health = await import('@/app/api/cron/health/route');

const SECRET = 'segredo-das-rotinas-123';
const req = (path: string, secret?: string) =>
  new NextRequest(`https://mikma.com.br${path}`, { headers: secret === undefined ? {} : { 'x-cron-secret': secret } });

const routes = [
  { path: '/api/cron/retention', GET: retention.GET, work: runRetention },
  { path: '/api/cron/restock-requests', GET: restock.GET, work: notifyRestockRequests },
  { path: '/api/cron/review-reminders', GET: reviews.GET, work: sendReviewReminders },
  { path: '/api/cron/nfe-contabilidade', GET: accounting.GET, work: runAccounting },
];

describe('rotinas: segredo do agendador', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  for (const r of routes) {
    it(`${r.path}: sem segredo ou com segredo errado, 401 sem rodar`, async () => {
      expect((await r.GET(req(r.path))).status).toBe(401);
      expect((await r.GET(req(r.path, 'errado'))).status).toBe(401);
      expect((await r.GET(req(r.path, SECRET.replace(/.$/, 'x')))).status).toBe(401);
      expect(r.work).not.toHaveBeenCalled();
    });

    it(`${r.path}: com o segredo, roda`, async () => {
      expect((await r.GET(req(r.path, SECRET))).status).toBe(200);
      expect(r.work).toHaveBeenCalledTimes(1);
    });
  }

  it('sem CRON_SECRET no servidor: nenhuma rotina roda, nem com cabeçalho vazio', async () => {
    vi.stubEnv('CRON_SECRET', '');
    for (const r of routes) {
      expect((await r.GET(req(r.path, ''))).status).toBe(401);
      expect(r.work).not.toHaveBeenCalled();
    }
  });

  it('/api/cron/health: 401 sem segredo', async () => {
    const res = await health.GET(req('/api/cron/health'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('/api/cron/health: só sim/não, nunca o valor de um segredo', async () => {
    vi.stubEnv('ABACATEPAY_API_KEY', 'chave-secreta-abc');
    vi.stubEnv('ABACATEPAY_WEBHOOK_SECRET', 'whsec-secreto');
    vi.stubEnv('STAFF_SESSION_SECRET', 'sessao-secreta');
    seed('settings/store', { originCep: '89000000' });
    const res = await health.GET(req('/api/cron/health', SECRET));
    const text = await res.text();
    expect(res.status).toBe(200);
    for (const v of [SECRET, 'chave-secreta-abc', 'whsec-secreto', 'sessao-secreta']) expect(text).not.toContain(v);
    expect(JSON.parse(text).env).toEqual({
      ABACATEPAY_API_KEY: true,
      ABACATEPAY_WEBHOOK_SECRET: true,
      CRON_SECRET: true,
      STAFF_SESSION_SECRET: true,
    });
    // Cache do frete: só contadores.
    expect(JSON.parse(text).freteCache).toEqual({ l1Hit: 0, redisHit: 0, miss: 0, erro: 0, memoria: 0 });
  });
});

describe('rotinas: uma parte que falha não pula as outras', () => {
  beforeEach(() => {
    resetDb();
    vi.clearAllMocks();
    vi.stubEnv('CRON_SECRET', SECRET);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('restock-requests: aviso de reposição falhou, a confirmação de troca sai e a rota acusa 500', async () => {
    notifyRestockRequests.mockRejectedValueOnce(new Error('firestore fora'));
    const res = await restock.GET(req('/api/cron/restock-requests', SECRET));
    expect(res.status).toBe(500);
    expect(confirmPendingReturns).toHaveBeenCalledTimes(1);
    expect(await res.json()).toMatchObject({ ok: false, trocas: { enviados: 1 } });
  });

  it('retention: prazos da LGPD falharam, o resto roda e a rota acusa 500', async () => {
    runRetention.mockRejectedValueOnce(new Error('firestore fora'));
    const res = await retention.GET(req('/api/cron/retention', SECRET));
    expect(res.status).toBe(500);
    expect(archiveInventoryHistory).toHaveBeenCalledTimes(1);
    expect(await res.json()).toMatchObject({ ok: false, shippingLedgerRecomputed: true });
  });
});
