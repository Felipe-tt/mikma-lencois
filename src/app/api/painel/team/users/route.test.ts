import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ pages: [] as unknown[][], byEmail: {} as Record<string, unknown>, listCalls: 0 }));

vi.mock('@/lib/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'admin1' } }),
  getClientIp: () => '1.1.1.1',
  tooManyRequests: () => new Response(null, { status: 429 }),
}));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {
    listUsers: async (_n: number, token?: string) => {
      state.listCalls++;
      const i = token ? Number(token) : 0;
      return { users: state.pages[i] ?? [], pageToken: i + 1 < state.pages.length ? String(i + 1) : undefined };
    },
    getUserByEmail: async (email: string) => {
      if (state.byEmail[email]) return state.byEmail[email];
      throw new Error('auth/user-not-found');
    },
  },
}));

const { GET } = await import('./route');
const call = async (q: string) => (await GET(new NextRequest(`https://x/api/painel/team/users?q=${encodeURIComponent(q)}`))).json();

const guest = (i: number) => ({ uid: `g${i}`, disabled: false, providerData: [] });
const person = (uid: string, email: string, name = '') => ({ uid, email, displayName: name, disabled: false, providerData: [{ providerId: 'password' }] });

describe('busca de contas para a equipe', () => {
  beforeEach(() => { state.pages = []; state.byEmail = {}; state.listCalls = 0; });

  it('e-mail completo acha a conta direto, sem percorrer a lista', async () => {
    state.byEmail['ana@x.com'] = person('u1', 'ana@x.com', 'Ana');
    const r = await call('Ana@X.com');
    expect(r.users.map((u: { uid: string }) => u.uid)).toEqual(['u1']);
    expect(state.listCalls).toBe(0);
  });

  it('acha cliente depois de uma página inteira de convidados', async () => {
    state.pages = [Array.from({ length: 3 }, (_, i) => guest(i)), [person('u2', 'bia@x.com', 'Bia')]];
    const r = await call('bia');
    expect(r.users.map((u: { uid: string }) => u.uid)).toEqual(['u2']);
  });

  it('não lista convidados nem quando a busca é vazia', async () => {
    state.pages = [[guest(1), person('u3', 'c@x.com')]];
    const r = await call('');
    expect(r.users.map((u: { uid: string }) => u.uid)).toEqual(['u3']);
  });
});
