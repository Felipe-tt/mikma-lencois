import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const saved = new Map<string, unknown>();
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (c: string) => ({
      doc: (id: string) => ({
        set: async (v: unknown) => {
          saved.set(`${c}/${id}`, v);
        },
      }),
    }),
  },
}));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true }));
process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');

const { GET, POST } = await import('./route');
const { unsubscribeToken, optOutId } = await import('@/lib/email/unsubscribe');

const url = (t: string) => `https://mikma.com.br/api/email/descadastrar?t=${encodeURIComponent(t)}`;

beforeEach(() => saved.clear());

describe('/api/email/descadastrar', () => {
  it('GET só mostra a página, não descadastra (link aberto por antivírus)', async () => {
    const res = await GET(new NextRequest(url(unsubscribeToken('ana@x.com'))));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<form method="post"');
    // A frase de "já foi" só depois do toque.
    expect(html).toContain('Falta um toque');
    expect(html).not.toContain('Você não vai mais receber');
    expect(saved.size).toBe(0);
  });

  it('POST em um clique (Gmail) descadastra', async () => {
    const res = await POST(
      new NextRequest(url(unsubscribeToken('ana@x.com')), {
        method: 'POST',
        body: 'List-Unsubscribe=One-Click',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      }),
    );
    expect(res.status).toBe(200);
    expect(saved.has(`emailOptOuts/${optOutId('ana@x.com')}`)).toBe(true);
  });

  it('token inválido não grava nada', async () => {
    const [id] = unsubscribeToken('ana@x.com').split('.');
    const res = await POST(new NextRequest(url(`${id}.falso`), { method: 'POST' }));
    expect(res.status).toBe(400);
    expect((await GET(new NextRequest(url('x')))).status).toBe(400);
    expect(saved.size).toBe(0);
  });
});
