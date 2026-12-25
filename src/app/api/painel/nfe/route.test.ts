import { NextRequest, NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

const saved = vi.hoisted(() => ({ bytes: 0, senha: '' }));
vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {},
  adminDb: { collection: () => ({ doc: () => ({ set: async () => {} }) }) },
}));
vi.mock('@/lib/platform/security', async () => {
  const real = await vi.importActual<typeof import('@/lib/platform/security')>('@/lib/platform/security');
  return { ...real, requireAdmin: async () => ({ uid: 'admin' }) };
});
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => 0 }));
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({}) }));
vi.mock('@/lib/nfe/certificate', async () => {
  const real = await vi.importActual<typeof import('@/lib/nfe/certificate')>('@/lib/nfe/certificate');
  return {
    ...real,
    saveCertificate: async (pfx: Buffer, password: string) => {
      saved.bytes = pfx.length;
      saved.senha = password;
      return { validTo: '2027-12-31T00:00:00.000Z' };
    },
  };
});

const { POST } = await import('./route');

describe('POST /api/painel/nfe (certificado A1)', () => {
  it('aceita um .pfx de tamanho real (passa do teto padrão de 8 KB)', async () => {
    const pfx = Buffer.alloc(9_000, 7);
    const res = await POST(
      new NextRequest('http://localhost/api/painel/nfe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pfxBase64: pfx.toString('base64'), password: '123456' }),
      }),
    );
    expect(res).toBeInstanceOf(NextResponse);
    expect(res.status).toBe(200);
    expect(saved).toEqual({ bytes: 9_000, senha: '123456' });
  });
});
