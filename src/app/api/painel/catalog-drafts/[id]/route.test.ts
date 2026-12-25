import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  draft: undefined as Record<string, unknown> | undefined,
  deleted: [] as string[],
  removedDoc: false,
}));

vi.mock('@/lib/platform/security', () => ({
  verifyAuth: async () => ({ ok: true, decoded: { uid: 'u1', role: 'seller' } }),
  tooManyRequests: () => new Response(null, { status: 429 }),
  safeJson: async (req: Request) => ({ ok: true, data: await req.json() }),
}));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 1 }));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'NOW' } }));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: !!state.draft, data: () => state.draft }),
        update: async (v: Record<string, unknown>) => {
          state.draft = { ...state.draft, ...v };
        },
        delete: async () => {
          state.removedDoc = true;
        },
      }),
    }),
  },
  adminStorage: {
    bucket: () => ({
      file: (p: string) => ({
        delete: async () => {
          state.deleted.push(p);
        },
      }),
    }),
  },
}));

const BUCKET = 'loja-teste.appspot.com';
process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = BUCKET;
const { PATCH, DELETE } = await import('./route');

const A = 'products/2026/12/draft_1765000000000_aaaaaa.webp';
const B = 'products/2026/12/draft_1765000000001_bbbbbb.webp';
const img = (path: string) => ({
  url: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=t`,
  path,
});
const params = { params: Promise.resolve({ id: 'd1' }) };
const req = (method: string, body?: unknown) =>
  new NextRequest('https://x/api/painel/catalog-drafts/d1', {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  });

describe('rascunho do catálogo: arquivos no Storage', () => {
  beforeEach(() => {
    state.draft = { status: 'draft', images: [img(A), img(B)] };
    state.deleted = [];
    state.removedDoc = false;
  });

  it('PATCH que tira uma imagem apaga só o arquivo dela', async () => {
    const res = await PATCH(req('PATCH', { images: [img(B)] }), params);
    expect(res.status).toBe(200);
    expect(state.deleted).toEqual([A]);
  });

  it('PATCH sem mexer nas imagens não apaga nada', async () => {
    await PATCH(req('PATCH', { name: 'Jogo de lençol' }), params);
    expect(state.deleted).toEqual([]);
  });

  it('DELETE apaga o rascunho e as imagens', async () => {
    const res = await DELETE(req('DELETE'), params);
    expect(res.status).toBe(200);
    expect(state.deleted.sort()).toEqual([A, B]);
    expect(state.removedDoc).toBe(true);
  });

  it('DELETE de rascunho publicado é recusado: as imagens são as fotos do produto', async () => {
    state.draft = { ...state.draft, status: 'published' };
    const res = await DELETE(req('DELETE'), params);
    expect(res.status).toBe(409);
    expect(state.deleted).toEqual([]);
    expect(state.removedDoc).toBe(false);
  });
});
