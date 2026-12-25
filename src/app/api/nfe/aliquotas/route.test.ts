import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Banco de mentira: settings/store e nfePrivado/contabilidade.
const db = vi.hoisted(() => ({ docs: {} as Record<string, Record<string, unknown>>, mails: [] as string[] }));
vi.mock('@/lib/firebase/admin', () => {
  const ref = (path: string) => ({
    get: async () => ({ data: () => db.docs[path] }),
    set: async (v: Record<string, unknown>) => {
      db.docs[path] = { ...db.docs[path], ...v };
    },
  });
  return {
    adminAuth: {},
    adminDb: {
      collection: (c: string) => ({ doc: (d: string) => ({ path: `${c}/${d}`, ...ref(`${c}/${d}`) }) }),
      batch: () => {
        const ops: Array<[string, Record<string, unknown>]> = [];
        return {
          set: (r: { path: string }, v: Record<string, unknown>) => {
            ops.push([r.path, v]);
          },
          commit: async () => {
            for (const [p, v] of ops) db.docs[p] = { ...db.docs[p], ...v };
          },
        };
      },
    },
  };
});
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/email/send', () => ({
  sendEmail: async ({ subject }: { subject: string }) => {
    db.mails.push(subject);
  },
}));
vi.mock('@/lib/auth/adminEmails', () => ({ adminEmails: async () => ['dono@mikma.com.br'] }));

const { POST } = await import('./route');
const { newLink } = await import('@/lib/nfe/contabilidade');

const post = (body: object) =>
  POST(
    new NextRequest('http://localhost/api/nfe/aliquotas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

let token = '';
beforeEach(() => {
  const link = newLink('2027-03', Date.now());
  token = link.token;
  db.mails = [];
  db.docs = {
    'nfePrivado/contabilidade': { email: 'fiscal@contab.com.br', ...link.fields, sends: 1 },
    'settings/store': { nfePIBSSN: '0,1', nfePCBSSN: '1,5' },
  };
});

describe('POST /api/nfe/aliquotas (tela da contabilidade)', () => {
  it('link certo: mostra o mês e as alíquotas atuais', async () => {
    const res = await post({ t: token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ mes: 'março de 2027', ibs: '0,1', cbs: '1,5', preenchido: false });
  });

  it('link errado ou vencido não abre nem grava', async () => {
    expect((await post({ t: 'x'.repeat(43) })).status).toBe(404);
    expect((await post({ t: 'x'.repeat(43), ibs: '9', cbs: '9' })).status).toBe(404);
    db.docs['nfePrivado/contabilidade'].tokenExpiresAt = Date.now() - 1;
    expect((await post({ t: token })).status).toBe(404);
    expect(db.docs['settings/store']).toEqual({ nfePIBSSN: '0,1', nfePCBSSN: '1,5' });
  });

  it('grava as duas, marca o mês e avisa o admin', async () => {
    const res = await post({ t: token, ibs: '0.17', cbs: '1,2345' });
    expect(res.status).toBe(200);
    expect(db.docs['settings/store']).toEqual({ nfePIBSSN: '0,17', nfePCBSSN: '1,2345' });
    expect(db.docs['nfePrivado/contabilidade']).toMatchObject({ filledMonth: '2027-03' });
    expect(db.mails).toEqual(['Alíquotas do IBS e da CBS de março de 2027 atualizadas']);
    // O mesmo link corrige.
    expect((await post({ t: token, ibs: '0,2', cbs: '1,3' })).status).toBe(200);
    expect(db.docs['settings/store']).toEqual({ nfePIBSSN: '0,2', nfePCBSSN: '1,3' });
  });

  it('valor inválido não grava', async () => {
    expect((await post({ t: token, ibs: '1,23456', cbs: '1' })).status).toBe(400);
    expect((await post({ t: token, ibs: 'abc', cbs: '1' })).status).toBe(400);
    expect(db.docs['settings/store']).toEqual({ nfePIBSSN: '0,1', nfePCBSSN: '1,5' });
  });
});
