import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/platform/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'u1', role: 'seller' } }),
  tooManyRequests: () => new Response(null, { status: 429 }),
}));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 1 }));
vi.mock('@/lib/firebase/signer', () => ({
  signerEmail: async () => 'assinador@projeto.iam.gserviceaccount.com',
  signRsaSha256Hex: async () => 'ab'.repeat(256),
}));

process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = 'loja-teste.appspot.com';
const { POST } = await import('./route');

const sign = (files: unknown) =>
  POST(
    new NextRequest('https://x/api/painel/catalog-drafts/sign-upload', {
      method: 'POST',
      body: JSON.stringify({ files }),
      headers: { 'content-type': 'application/json' },
    }),
  );

describe('POST /api/painel/catalog-drafts/sign-upload', () => {
  it('assina o limite de tamanho do arquivo junto com a URL', async () => {
    const res = await sign([{ contentType: 'image/webp', sizeBytes: 123_456 }]);
    expect(res.status).toBe(200);
    const { uploads } = (await res.json()) as {
      uploads: Array<{ signedUrl: string; destination: string; headers: Record<string, string> }>;
    };
    expect(uploads).toHaveLength(1);
    const [u] = uploads;
    expect(u.headers['x-goog-content-length-range']).toBe('1,123456');
    expect(u.destination).toMatch(/^products\/\d{4}\/\d{2}\/draft_\d+_[a-z0-9]+\.webp$/);
    // O Storage só aceita o PUT com os cabeçalhos assinados: o limite e o tipo estão neles.
    const signed = new URL(u.signedUrl).searchParams.get('X-Goog-SignedHeaders')?.split(';');
    expect(signed).toEqual(expect.arrayContaining(['content-type', 'x-goog-content-length-range']));
    expect(u.headers['x-goog-meta-firebasestoragedownloadtokens']).toBeTruthy();
  });

  it('recusa arquivo acima de 5MB ou que não é webp', async () => {
    expect((await sign([{ contentType: 'image/webp', sizeBytes: 5 * 1024 * 1024 + 1 }])).status).toBe(400);
    expect((await sign([{ contentType: 'image/png', sizeBytes: 1000 }])).status).toBe(400);
  });
});
