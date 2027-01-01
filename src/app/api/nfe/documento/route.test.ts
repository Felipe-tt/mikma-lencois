import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));

process.env.STAFF_SESSION_SECRET = 'chave-de-teste-com-mais-de-32-caracteres';
const { resetDb, seed } = await import('@/test/fakeFirestore');
const { nfeDocToken } = await import('@/lib/nfe/service');
const { nfeDocUrl } = await import('@/lib/nfe/links');
const { GET } = await import('./route');

const get = (url: string) => GET(new NextRequest(`https://mikma.com.br${url}`));
const rec = (chave: string) => ({
  status: 'autorizada' as const,
  environment: 'producao' as const,
  chave,
  docToken: nfeDocToken('o1', 'producao'),
});

beforeEach(() => {
  resetDb();
  seed('orders/o1', { nfe: rec('111'), nfeDev: { t1: rec('222') } });
  seed('orders/o1/nfeDocs/111', { xml: '<venda/>' });
  seed('orders/o1/nfeDocs/222', { xml: '<devolucao/>' });
});

describe('documento da nota fiscal', () => {
  it('o link da venda abre a venda, e o da devolução abre a devolução', async () => {
    expect(await (await get(nfeDocUrl('o1', rec('111'), 'xml')!)).text()).toBe('<venda/>');
    expect(await (await get(nfeDocUrl('o1', rec('222'), 'xml', 't1')!)).text()).toBe('<devolucao/>');
  });
  it('troca de outro pedido, chave estranha ou assinatura errada não abrem nada', async () => {
    const t = nfeDocToken('o1', 'producao');
    for (const q of [`o=o1&e=producao&t=${t}&d=t9`, `o=o1&e=producao&t=${t}&d=a.b`, 'o=o1&e=producao&t=x&d=t1']) {
      expect((await get(`/api/nfe/documento?tipo=xml&${q}`)).status).toBe(404);
    }
  });
});
