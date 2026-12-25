import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/lib/platform/rateLimit';
import { apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
}));
// Criptografia de mentira: o que importa aqui é de quem é o documento.
vi.mock('@/lib/platform/piiCrypto', () => ({
  readPii: (p: Record<string, unknown> | undefined) => ({
    cpf: String(p?.cpfEnc ?? '').replace('enc:', ''),
    phone: String(p?.phoneEnc ?? '').replace('enc:', ''),
  }),
  piiPatch: (v: { cpf?: string; phone?: string }) => ({
    ...(v.cpf !== undefined ? { cpfEnc: `enc:${v.cpf}`, cpfHash: `h:${v.cpf}` } : {}),
    ...(v.phone !== undefined ? { phoneEnc: `enc:${v.phone}` } : {}),
  }),
  cpfBlindIndex: (cpf: string) => `h:${cpf.replace(/\D/g, '')}`,
}));
// O piso de tempo da resposta é conferido pelas chamadas (sem esperar de verdade).
const esperarRespostaMinima = vi.fn(async (_started: number, _ms: number) => {});
vi.mock('@/lib/platform/respostaMinima', () => ({ esperarRespostaMinima }));
process.env.PII_ENCRYPTION_KEY = 'chave-de-teste';

const { GET, PUT, CPF_CHANGE_MIN_MS } = await import('./route');

const get = (token: string | null = 'cliente') => GET(apiReq('/api/user/pii', { method: 'GET', token }));
const put = (body: unknown, token: string | null = 'cliente') =>
  PUT(apiReq('/api/user/pii', { method: 'PUT', token, body }));

describe('/api/user/pii', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    vi.mocked(rateLimit).mockReset().mockResolvedValue(true);
    esperarRespostaMinima.mockClear();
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
    expect(read('users/cliente1')).toEqual({
      name: 'Maria',
      cpfEnc: 'enc:11144477735',
      cpfHash: 'h:11144477735',
      phoneEnc: 'enc:47988887777',
    });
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
      expect((await put({ cpf: '39053344705' })).status).toBe(200);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:39053344705');
    });

    it('a leitura avisa o checkout e o perfil (cpfLocked)', async () => {
      seed('orders/p1', { userId: 'cliente1', status: 'preparing', payment: { paidAt: 'ts' } });
      expect((await (await get()).json()).cpfLocked).toBe(true);
      expect((await (await get('outro')).json()).cpfLocked).toBe(false);
    });
  });

  describe('CPF com dona (outra conta com compra paga)', () => {
    const IN_OTHER_ACCOUNT = 'Este CPF já está em outra conta. Se for seu, fale com a loja pelo WhatsApp.';

    it('CPF de quem já comprou: 409 educado, sem dados da outra conta, e não grava', async () => {
      seed('cpfDono/h:11144477735', { uid: 'cliente2' });
      const res = await put({ cpf: '111.444.777-35' });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: IN_OTHER_ACCOUNT, field: 'cpf', code: 'CPF_EM_OUTRA_CONTA' });
      expect(JSON.stringify(body)).not.toMatch(/cliente2|example\.com|João/);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
    });

    it('compra paga de antes do índice também conta (e o índice fica gravado)', async () => {
      seed('users/cliente2', { name: 'João', cpfEnc: 'enc:11144477735', cpfHash: 'h:11144477735' });
      seed('orders/p9', { userId: 'cliente2', status: 'delivered', payment: { paidAt: 'ts' } });
      expect((await put({ cpf: '11144477735' })).status).toBe(409);
      expect(read('cpfDono/h:11144477735')?.uid).toBe('cliente2');
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
    });

    it('a própria dona grava o CPF dela (primeiro CPF ou o mesmo de novo)', async () => {
      seed('users/cliente1', { name: 'Maria' });
      seed('cpfDono/h:52998224725', { uid: 'cliente1' });
      expect((await put({ cpf: '52998224725' })).status).toBe(200);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
    });

    it('CPF de outra conta sem compra paga: grava (ainda não tem dona)', async () => {
      seed('users/cliente2', { name: 'João', cpfEnc: 'enc:11144477735', cpfHash: 'h:11144477735' });
      seed('orders/p9', { userId: 'cliente2', status: 'payment_expired' });
      expect((await put({ cpf: '11144477735' })).status).toBe(200);
      expect(read('cpfDono/h:11144477735')).toBeUndefined();
    });

    it('com ou sem dona, a resposta espera o mesmo piso de tempo', async () => {
      seed('cpfDono/h:11144477735', { uid: 'cliente2' });
      expect((await put({ cpf: '11144477735' })).status).toBe(409);
      expect((await put({ cpf: '39053344705' })).status).toBe(200);
      expect(esperarRespostaMinima).toHaveBeenCalledTimes(2);
      expect(esperarRespostaMinima.mock.calls.map(c => c[1])).toEqual([CPF_CHANGE_MIN_MS, CPF_CHANGE_MIN_MS]);
      expect(CPF_CHANGE_MIN_MS).toBeGreaterThanOrEqual(500);
    });

    it('troca de CPF tem limite por conta e por IP; o mesmo CPF de novo não conta', async () => {
      expect((await put({ cpf: '529.982.247-25' })).status).toBe(200);
      expect(vi.mocked(rateLimit).mock.calls.map(c => c[0])).toEqual(['user-pii:cliente1']);
      vi.mocked(rateLimit).mockImplementation(async key => !key.startsWith('user-pii-cpf:'));
      const res = await put({ cpf: '11144477735' });
      expect(res.status).toBe(429);
      expect(read('users/cliente1')?.cpfEnc).toBe('enc:52998224725');
      vi.mocked(rateLimit).mockImplementation(async key => !key.startsWith('user-pii-cpf-ip:'));
      expect((await put({ cpf: '11144477735' })).status).toBe(429);
      expect(vi.mocked(rateLimit).mock.calls.some(c => c[0] === 'user-pii-cpf-ip:203.0.113.7')).toBe(true);
    });
  });
});
