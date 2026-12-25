import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TOKENS, apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
vi.mock('@/lib/settings', () => ({ getSettings: vi.fn(async () => ({ abacatePaySandboxMode: false })) }));

const { PATCH, DELETE } = await import('./route');

const ID = 'sc_' + 'c'.repeat(20);
const ID2 = 'sc_' + 'd'.repeat(20);
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) });
const patch = (body: unknown, token: string | null = 'cliente', id = ID) =>
  PATCH(apiReq(`/api/user/cards/${id}`, { method: 'PATCH', token, body }), ctx(id));
const del = (token: string | null = 'cliente', id = ID) =>
  DELETE(apiReq(`/api/user/cards/${id}`, { method: 'DELETE', token }), ctx(id));

const card = {
  uid: 'cliente1',
  env: 'prod',
  brand: 'visa',
  last4: '4242',
  cardToken: 'tok_secreto',
  isDefault: true,
  label: 'Meu',
};

describe('/api/user/cards/[id]', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    seed(`savedCards/${ID}`, card);
    seed(`savedCards/${ID2}`, { ...card, isDefault: false, last4: '1111', label: 'Outro' });
    TOKENS.convidado = { uid: 'conv1', firebase: { sign_in_provider: 'anonymous' } };
  });

  it('sem login: 401', async () => {
    expect((await patch({ label: 'x' }, null)).status).toBe(401);
    expect((await del(null)).status).toBe(401);
    expect(read(`savedCards/${ID}`)).toBeDefined();
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await del()).status).toBe(403);
    expect(read(`savedCards/${ID}`)).toBeDefined();
  });

  it('convidado: 403', async () => {
    expect((await del('convidado')).status).toBe(403);
  });

  it('cartão de outra pessoa: 404 e nada muda', async () => {
    expect((await patch({ label: 'Roubado' }, 'outro')).status).toBe(404);
    expect((await del('outro')).status).toBe(404);
    expect(read(`savedCards/${ID}`)).toMatchObject({ label: 'Meu' });
  });

  it('id fora do formato: 404', async () => {
    expect((await del('cliente', '../users')).status).toBe(404);
  });

  it('corpo inválido: 400', async () => {
    expect((await patch({})).status).toBe(400);
    expect((await patch({ label: 'x'.repeat(61) })).status).toBe(400);
    expect((await patch({ label: 'x', cardToken: 'outro' })).status).toBe(400);
    expect((await patch({ isDefault: false })).status).toBe(400);
  });

  it('dono muda o apelido e o padrão', async () => {
    expect((await patch({ isDefault: true }, 'cliente', ID2)).status).toBe(200);
    expect(read(`savedCards/${ID2}`)?.isDefault).toBe(true);
    expect(read(`savedCards/${ID}`)?.isDefault).toBe(false);
  });

  it('dono apaga: o outro cartão vira o padrão', async () => {
    expect((await del()).status).toBe(200);
    expect(read(`savedCards/${ID}`)).toBeUndefined();
    expect(read(`savedCards/${ID2}`)?.isDefault).toBe(true);
  });
});
