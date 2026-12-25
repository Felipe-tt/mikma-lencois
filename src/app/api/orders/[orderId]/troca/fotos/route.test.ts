import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

const saved: Array<{ path: string; bytes: number; opts: unknown }> = [];
vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => ({
  ...(await import('@/app/api/__tests__/fakeFirestore')).adminModule,
  adminStorage: {
    bucket: () => ({
      file: (path: string) => ({
        save: async (buf: Buffer, opts: unknown) => {
          saved.push({ path, bytes: buf.length, opts });
        },
      }),
    }),
  },
}));
let permitido = true;
const rateLimit = vi.fn(async (..._a: unknown[]) => permitido);
vi.mock('@/lib/rateLimit', () => ({ rateLimit, rateLimitRetryAfter: () => 60_000 }));
vi.mock('@/lib/auth/loginTicket', () => ({ requireTrustedLogin: async () => null }));

const { POST } = await import('./route');

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
function enviar(body: Uint8Array | string, { orderId = 'o1', n = '0', token = 'cliente' as string | null } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'image/jpeg', 'x-forwarded-for': '203.0.113.7' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const req = new NextRequest(`https://mikma.com.br/api/orders/${orderId}/troca/fotos?n=${n}`, {
    method: 'POST',
    headers,
    body: body as BodyInit,
  });
  return POST(req, { params: Promise.resolve({ orderId }) });
}

describe('POST /api/orders/[orderId]/troca/fotos', () => {
  beforeEach(() => {
    resetDb();
    saved.length = 0;
    permitido = true;
    rateLimit.mockClear();
    seed('orders/o1', {
      userId: 'cliente1',
      status: 'delivered',
      delivery: { carrier: 'correios_pac', deliveredAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
    });
    seed('orders/velho', {
      userId: 'cliente1',
      status: 'delivered',
      delivery: { carrier: 'correios_pac', deliveredAt: '2020-01-01T12:00:00.000Z' },
      createdAt: '2020-01-01T12:00:00.000Z',
    });
  });

  it('dono do pedido no prazo: grava em returns/{uid}/ e devolve o caminho que a troca aceita', async () => {
    const res = await enviar(JPEG, { n: '2' });
    expect(res.status).toBe(200);
    const { path } = await res.json();
    expect(path).toMatch(/^returns\/cliente1\/\d+_2\.jpg$/);
    expect(saved).toEqual([expect.objectContaining({ path, bytes: JPEG.length })]);
    expect(saved[0].opts).toMatchObject({ metadata: { contentType: 'image/jpeg', metadata: { privado: '1' } } });
    expect(rateLimit).toHaveBeenCalledWith('troca-fotos:cliente1', 12, 86_400_000);
  });

  it('passou do limite de fotos do dia: 429 e nada gravado', async () => {
    permitido = false;
    expect((await enviar(JPEG)).status).toBe(429);
    expect(saved).toEqual([]);
  });

  it('sem login, pedido de outra pessoa, inexistente ou fora do prazo: nada gravado', async () => {
    expect((await enviar(JPEG, { token: null })).status).toBe(401);
    expect((await enviar(JPEG, { token: 'outro' })).status).toBe(404);
    expect((await enviar(JPEG, { orderId: 'naoexiste' })).status).toBe(404);
    expect((await enviar(JPEG, { orderId: 'velho' })).status).toBe(409);
    expect(saved).toEqual([]);
    // Recusa antes do contador: não gasta a cota de quem é dono.
    expect(rateLimit).not.toHaveBeenCalled();
  });

  it('não é JPEG, grande demais ou índice fora de 0..3: recusa', async () => {
    expect((await enviar('<svg onload=alert(1)>')).status).toBe(400);
    expect((await enviar(new Uint8Array(3 * 1024 * 1024 + 1).fill(0xff))).status).toBe(413);
    expect((await enviar(JPEG, { n: '4' })).status).toBe(400);
    expect((await enviar(JPEG, { n: 'x' })).status).toBe(400);
    expect(saved).toEqual([]);
  });
});
