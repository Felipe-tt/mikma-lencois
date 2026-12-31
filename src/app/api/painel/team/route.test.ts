import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Ordem das chamadas: a marca de revogação precisa vir antes de encerrar as
// sessões (o login seguinte, já com o papel novo, fica depois dela).
const state = vi.hoisted(() => ({
  calls: [] as string[],
  users: {} as Record<
    string,
    { uid: string; email: string; emailVerified: boolean; customClaims?: Record<string, unknown> }
  >,
}));

vi.mock('@/lib/platform/security', () => ({
  requireAdmin: async () => ({ uid: 'admin1', email: 'dona@x.com' }),
  limitPerMinute: async () => null,
  validateBody: async (req: Request, schema: import('zod').ZodType) => {
    const parsed = schema.safeParse(await req.json());
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, response: new Response(null, { status: 400 }) };
  },
}));
vi.mock('@/lib/auth/authStamp', () => ({
  restampAccount: async () => {
    state.calls.push('restamp');
  },
}));
vi.mock('@/lib/staff/staffDevices', () => ({
  forgetStaffDevices: async () => {
    state.calls.push('forgetDevices');
  },
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW' } }));
vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {
    getUserByEmail: async (email: string) => {
      const u = Object.values(state.users).find(x => x.email === email);
      if (!u) throw new Error('not found');
      return u;
    },
    getUser: async (uid: string) => {
      if (!state.users[uid]) throw Object.assign(new Error('not found'), { code: 'auth/user-not-found' });
      return state.users[uid];
    },
    setCustomUserClaims: async (uid: string, claims: Record<string, unknown>) => {
      state.calls.push(`claims:${uid}:${claims.role}`);
    },
    revokeRefreshTokens: async (uid: string) => {
      state.calls.push(`revoke:${uid}`);
    },
  },
  adminDb: {
    collection: (name: string) => ({
      doc: (id: string) => ({
        set: async (data: Record<string, unknown>) => {
          state.calls.push(`set:${name}/${id}${'demotedTo' in data ? `:${data.demotedTo}` : ''}`);
        },
        delete: async () => {
          state.calls.push(`delete:${name}/${id}`);
        },
      }),
    }),
  },
}));

const { POST, DELETE } = await import('./route');
const req = (method: string, body: unknown) =>
  new NextRequest('https://x/api/painel/team', {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });

describe('equipe: troca de papel', () => {
  beforeEach(() => {
    state.calls = [];
    state.users = {
      a2: { uid: 'a2', email: 'socio@x.com', emailVerified: true, customClaims: { role: 'admin' } },
      s1: { uid: 's1', email: 'vend@x.com', emailVerified: true, customClaims: { role: 'seller' } },
      b1: { uid: 'b1', email: 'cli@x.com', emailVerified: true, customClaims: { role: 'buyer' } },
    };
  });

  it('admin rebaixado a vendedor ganha a marca antes de encerrar as sessões', async () => {
    const res = await POST(req('POST', { email: 'socio@x.com', role: 'seller' }));
    expect(res.status).toBe(200);
    const mark = state.calls.indexOf('set:staffRevoked/a2:seller');
    expect(mark).toBeGreaterThan(state.calls.indexOf('claims:a2:seller'));
    expect(mark).toBeLessThan(state.calls.indexOf('revoke:a2'));
    expect(state.calls).not.toContain('delete:staffRevoked/a2');
  });

  // A marca só barra login anterior a ela. Apagada na volta, o token de
  // antes da saída (ainda com role admin) voltava a valer no banco.
  it('quem volta para a equipe mantém a marca de quando saiu', async () => {
    await POST(req('POST', { email: 'cli@x.com', role: 'seller' }));
    expect(state.calls.some(c => c.includes('staffRevoked'))).toBe(false);
    expect(state.calls).toContain('revoke:b1');
  });

  it('admin rebaixado e salvo de novo como vendedor não perde a marca', async () => {
    await POST(req('POST', { email: 'socio@x.com', role: 'seller' }));
    state.users.a2.customClaims = { role: 'seller' };
    state.calls = [];
    await POST(req('POST', { email: 'socio@x.com', role: 'seller' }));
    expect(state.calls.some(c => c.includes('staffRevoked'))).toBe(false);
  });

  it('vendedor promovido a admin não ganha marca', async () => {
    await POST(req('POST', { email: 'vend@x.com', role: 'admin' }));
    expect(state.calls.some(c => c.includes('staffRevoked'))).toBe(false);
  });

  it('remoção grava a marca antes de encerrar as sessões', async () => {
    const res = await DELETE(req('DELETE', { uid: 's1' }));
    expect(res.status).toBe(200);
    const mark = state.calls.indexOf('set:staffRevoked/s1');
    expect(mark).toBeGreaterThan(state.calls.indexOf('claims:s1:buyer'));
    expect(mark).toBeLessThan(state.calls.indexOf('revoke:s1'));
    expect(state.calls).toContain('delete:team/s1');
    expect(state.calls).toContain('forgetDevices');
  });

  it('quem excluiu a própria conta sai da lista', async () => {
    const res = await DELETE(req('DELETE', { uid: 'sumiu' }));
    expect(res.status).toBe(200);
    expect(state.calls).toEqual(['delete:team/sumiu', 'forgetDevices']);
  });

  it('admin não remove a si mesmo', async () => {
    const res = await DELETE(req('DELETE', { uid: 'admin1' }));
    expect(res.status).toBe(400);
    expect(state.calls).toEqual([]);
  });
});
