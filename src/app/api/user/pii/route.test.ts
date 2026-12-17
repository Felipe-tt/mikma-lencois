import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
// Criptografia de mentira: o que importa aqui é de quem é o documento.
vi.mock('@/lib/piiCrypto', () => ({
  readPii: (p: Record<string, unknown> | undefined) => ({ cpf: String(p?.cpfEnc ?? '').replace('enc:', ''), phone: String(p?.phoneEnc ?? '').replace('enc:', '') }),
  piiPatch: (v: { cpf?: string; phone?: string }) => ({
    ...(v.cpf !== undefined ? { cpfEnc: `enc:${v.cpf}` } : {}),
    ...(v.phone !== undefined ? { phoneEnc: `enc:${v.phone}` } : {}),
  }),
}));

import { apiReq, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
import { rateLimit } from '@/lib/rateLimit';
const { GET, PUT } = await import('./route');

const get = (token: string | null = 'cliente') => GET(apiReq('/api/user/pii', { method: 'GET', token }));
const put = (body: unknown, token: string | null = 'cliente') => PUT(apiReq('/api/user/pii', { method: 'PUT', token, body }));

describe('/api/user/pii', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockResolvedValue(true);
    seed('users/cliente1', { name: 'Maria', cpfEnc: 'enc:52998224725', phoneEnc: 'enc:47999990000' });
    seed('users/cliente2', { name: 'João', cpfEnc: 'enc:11144477735' });
  });

  it('sem login: 401 na leitura e na gravação', async () => {
    expect((await get(null)).status).toBe(401);
    expect((await put({ cpf: '11144477735' }, null)).status).toBe(401);
  });

  it('login sem a checagem do site: 403 e não grava', async () => {
    trusted = false;
    expect((await get()).status).toBe(403);
    expect((await put({ phone: '47988887777' })).status).toBe(403);
    expect(read('users/cliente1')?.phoneEnc).toBe('enc:47999990000');
  });

  it('lê só o próprio CPF e telefone, sem cache', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ cpf: '52998224725', phone: '47999990000', cpfLocked: false });
    expect(await (await get('outro')).json()).toEqual({ cpf: '11144477735', phone: '', cpfLocked: false });
  });

  it('leitura acima do limite: 429', async () => {
    vi.mocked(rateLimit).mockResolvedValue(false);
    expect((await get()).status).toBe(429);
  });

  it('CPF inválido: 400 com o campo', async () => {
    const res = await put({ cpf: '12345678900' });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe('cpf');
    expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
  });

  it('telefone inválido: 400 com o campo', async () => {
    const res = await put({ phone: '123' });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe('phone');
  });

  it('campo a mais (ex.: uid de outra conta) é recusado', async () => {
    expect((await put({ cpf: '11144477735', uid: 'cliente2' })).status).toBe(400);
    expect(read('users/cliente2')?.cpfEnc).toBe('enc:11144477735');
  });

  it('grava normalizado só na própria conta, sem apagar o resto do perfil', async () => {
    expect((await put({ cpf: '111.444.777-35', phone: '(47) 98888-7777' })).status).toBe(200);
    expect(read('users/cliente1')).toEqual({ name: 'Maria', cpfEnc: 'enc:11144477735', phoneEnc: 'enc:47988887777' });
    expect(read('users/cliente2')?.cpfEnc).toBe('enc:11144477735');
  });

  describe('CPF travado depois da primeira compra paga', () => {
    const LOCKED = 'O CPF não pode ser trocado depois da primeira compra. Se precisar corrigir, fale com a loja.';

    it('primeiro CPF: grava mesmo com pedido pago', async () => {
      seed('users/cliente1', { name: 'Maria' });
      seed('orders/p1', { userId: 'cliente1', status: 'delivered', payment: { paidAt: 'ts' } });
      expect((await put({ cpf: '111.444.777-35' })).status).toBe(200);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:11144477735');
    });

    it('o mesmo CPF de novo passa (o checkout grava a cada compra)', async () => {
      seed('orders/p1', { userId: 'cliente1', status: 'paid', payment: { paidAt: 'ts' } });
      expect((await put({ cpf: '529.982.247-25', phone: '47988887777' })).status).toBe(200);
      expect(read('users/cliente1')?.phoneEnc).toBe('enc:47988887777');
    });

    it.each([
      ['pago', { status: 'paid', payment: { paidAt: 'ts' } }],
      ['enviado', { status: 'shipped', payment: { paidAt: 'ts' } }],
      ['cancelado depois de pago', { status: 'cancelled', payment: { paidAt: 'ts', refundStatus: 'done' } }],
      ['pago depois de expirar', { status: 'payment_expired', payment: { lateCaptureTxId: 'tx1' } }],
    ])('trocar com pedido %s: 409 e não grava', async (_, order) => {
      seed('orders/p1', { userId: 'cliente1', ...order });
      const res = await put({ cpf: '11144477735' });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(LOCKED);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
    });

    it('apagar o CPF também é recusado depois da compra', async () => {
      seed('orders/p1', { userId: 'cliente1', status: 'delivered', payment: { paidAt: 'ts' } });
      expect((await put({ cpf: '' })).status).toBe(409);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
    });

    it('sem pedido pago troca normalmente (PIX vencido, cancelado sem pagar, pedido de outra conta)', async () => {
      seed('orders/p1', { userId: 'cliente1', status: 'pending_payment' });
      seed('orders/p2', { userId: 'cliente1', status: 'payment_expired', payment: {} });
      seed('orders/p3', { userId: 'cliente1', status: 'cancelled' });
      seed('orders/p4', { userId: 'cliente2', status: 'delivered', payment: { paidAt: 'ts' } });
      expect((await put({ cpf: '11144477735' })).status).toBe(200);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:11144477735');
    });

    it('a leitura avisa o checkout e o perfil (cpfLocked)', async () => {
      seed('orders/p1', { userId: 'cliente1', status: 'preparing', payment: { paidAt: 'ts' } });
      expect((await (await get()).json()).cpfLocked).toBe(true);
      expect((await (await get('outro')).json()).cpfLocked).toBe(false);
    });
  });
});
