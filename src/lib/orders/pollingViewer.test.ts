import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiReq, resetDb, seed, TOKENS } from '@/app/api/__tests__/fakeFirestore';

import { pollingViewer } from './pollingViewer';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);

const AUTH_TIME = Math.floor(Date.now() / 1000);
TOKENS['senha-direta'] = { uid: 'cliente9', auth_time: AUTH_TIME, firebase: { sign_in_provider: 'password' } };
TOKENS.convidado = { uid: 'convidado1', auth_time: AUTH_TIME, firebase: { sign_in_provider: 'custom' } };
afterAll(() => {
  delete TOKENS['senha-direta'];
  delete TOKENS.convidado;
});

const viewer = (token: string | null) => pollingViewer(apiReq('/api/orders/p1/uber-proof', { method: 'GET', token }));

describe('pollingViewer', () => {
  beforeEach(() => resetDb());

  it('sem login: 401', async () => {
    expect(((await viewer(null)) as Response).status).toBe(401);
  });

  it('login com senha que não passou pela checagem do site: 403', async () => {
    const res = (await viewer('senha-direta')) as Response;
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('login_check');
  });

  it('o mesmo login depois da checagem do site passa', async () => {
    seed(`trusted_logins/cliente9_${AUTH_TIME}`, { uid: 'cliente9' });
    expect(await viewer('senha-direta')).toEqual({ uid: 'cliente9', staff: false });
  });

  it('convidado segue sem checagem extra', async () => {
    expect(await viewer('convidado')).toEqual({ uid: 'convidado1', staff: false });
  });

  it('equipe com a segunda etapa vale como equipe', async () => {
    expect(await viewer('vendedor')).toEqual({ uid: 'vendedor1', staff: true });
  });
});
