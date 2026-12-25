import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { adminAuth, apiReq, read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: vi.fn(async () => true), rateLimitRetryAfter: () => 60_000 }));
let trusted = true;
const forgetTrustedLogins = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/auth/loginTicket', () => ({
  requireTrustedLogin: async () => (trusted ? null : NextResponse.json({ error: 'login_check' }, { status: 403 })),
  forgetTrustedLogins,
}));
let blocker: string | null = null;
const deleteUserReviews = vi.fn(async (..._a: unknown[]) => 0);
vi.mock('@/lib/auth/accountDeletion', () => ({ deletionBlocker: async () => blocker, deleteUserReviews }));
vi.mock('@/lib/auth/userDevices', () => ({ forgetUserDevices: vi.fn(async () => {}) }));
vi.mock('@/lib/staff/staffDevices', () => ({ forgetStaffDevices: vi.fn(async () => {}) }));
vi.mock('@/lib/auth/authStamp', () => ({ forgetAuthStamp: vi.fn(async () => {}) }));
const deleteAllSavedCards = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/payments/savedCards', () => ({ deleteAllSavedCards }));
const forgetPasskeys = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/auth/passkeys', () => ({ forgetPasskeys }));
vi.mock('@/lib/inventory/revalidarEstoque', () => ({ revalidarEstoqueDoPedido: vi.fn() }));
const releaseCouponUse = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/orders/couponUsage', () => ({ releaseCouponUse }));
const sendEmail = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/email/send', () => ({ emailEnabled: () => true, sendEmail }));

const { DELETE } = await import('./route');

const auth = adminAuth as typeof adminAuth & {
  revokeRefreshTokens: ReturnType<typeof vi.fn>;
  deleteUser: ReturnType<typeof vi.fn>;
};
auth.revokeRefreshTokens = vi.fn(async () => {});
auth.deleteUser = vi.fn(async () => {});

const del = (token: string | null = 'cliente') => DELETE(apiReq('/api/user/delete', { method: 'DELETE', token }));
const items = [{ sku: 'lencol1_casal', productId: 'lencol1', quantity: 2 }];

describe('DELETE /api/user/delete', () => {
  beforeEach(() => {
    resetDb();
    trusted = true;
    blocker = null;
    vi.clearAllMocks();
    vi.mocked(adminAuth.getUser).mockResolvedValue({
      uid: 'cliente1',
      email: 'Maria@Example.com',
      emailVerified: true,
      providerData: [{}],
    } as never);
    seed('users/cliente1', { name: 'Maria Silva', cpfEnc: 'x' });
    seed('carts/cliente1', { items: [], share: { token: 'tok1' } });
    seed('sharedCarts/tok1', { uid: 'cliente1' });
    seed('wishlists/cliente1', { ids: [] });
    seed('notifications/cliente1/items/n1', { message: 'oi' });
    seed('restockRequests/r1', { email: 'maria@example.com' });
    seed('restockRequests/r2', { email: 'outra@example.com' });
    seed('users/cliente2', { name: 'Outra' });
  });

  it('sem login: 401 e nada é apagado', async () => {
    expect((await del(null)).status).toBe(401);
    expect(read('users/cliente1')).toBeDefined();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it('login sem a checagem do site: 403', async () => {
    trusted = false;
    expect((await del()).status).toBe(403);
    expect(read('users/cliente1')).toBeDefined();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it('equipe só com a senha (sem a segunda etapa): 403 e a conta fica', async () => {
    seed('users/vendedor1', { name: 'Ana Loja' });
    const res = await del('vendedor-sem-2fa');
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'mfa_required' });
    expect(read('users/vendedor1')).toBeDefined();
    expect(auth.deleteUser).not.toHaveBeenCalled();
    expect(auth.revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('equipe com a segunda etapa apaga a própria conta', async () => {
    seed('users/vendedor1', { name: 'Ana Loja' });
    expect((await del('vendedor')).status).toBe(200);
    expect(auth.deleteUser).toHaveBeenCalledWith('vendedor1');
  });

  it('pedido a caminho: 409 e a conta fica', async () => {
    blocker = 'Você tem um pedido a caminho.';
    const res = await del();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ blocked: true });
    expect(read('users/cliente1')).toBeDefined();
    expect(auth.deleteUser).not.toHaveBeenCalled();
  });

  it('apaga os dados da pessoa, só dela, e a conta', async () => {
    expect((await del()).status).toBe(200);
    for (const p of [
      'users/cliente1',
      'carts/cliente1',
      'sharedCarts/tok1',
      'wishlists/cliente1',
      'notifications/cliente1/items/n1',
      'restockRequests/r1',
    ]) {
      expect(read(p), p).toBeUndefined();
    }
    expect(read('users/cliente2')).toBeDefined();
    expect(read('restockRequests/r2')).toBeDefined();
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith('cliente1');
    expect(auth.deleteUser).toHaveBeenCalledWith('cliente1');
    expect(deleteUserReviews).toHaveBeenCalledWith('cliente1');
    expect(deleteAllSavedCards.mock.calls[0][1]).toBe('cliente1');
    expect(forgetPasskeys).toHaveBeenCalledWith('cliente1');
    expect(forgetTrustedLogins.mock.calls[0][1]).toBe('cliente1');
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((sendEmail.mock.calls[0][0] as { to: string }).to).toBe('maria@example.com');
  });

  it('dona do CPF: o índice sai junto, e o de outra dona fica', async () => {
    seed('users/cliente1', { name: 'Maria Silva', cpfEnc: 'x', cpfHash: 'hMaria' });
    seed('cpfDono/hMaria', { uid: 'cliente1' });
    seed('cpfDono/hOutra', { uid: 'cliente2' });
    expect((await del()).status).toBe(200);
    expect(read('cpfDono/hMaria')).toBeUndefined();
    expect(read('cpfDono/hOutra')).toBeDefined();
  });

  it('CPF de outra dona no perfil: não apaga o índice dela', async () => {
    seed('users/cliente1', { name: 'Maria Silva', cpfEnc: 'x', cpfHash: 'hOutra' });
    seed('cpfDono/hOutra', { uid: 'cliente2' });
    expect((await del()).status).toBe(200);
    expect(read('cpfDono/hOutra')?.uid).toBe('cliente2');
  });

  it('token de link de outra pessoa gravado no próprio carrinho: o link dela fica', async () => {
    seed('carts/cliente1', { items: [], share: { token: 'tokDela' } });
    seed('sharedCarts/tokDela', { uid: 'cliente2' });
    expect((await del()).status).toBe(200);
    expect(read('carts/cliente1')).toBeUndefined();
    expect(read('sharedCarts/tokDela')).toEqual({ uid: 'cliente2' });
  });

  it('cancela os pedidos não pagos (libera a reserva e o cupom) e deixa os pagos', async () => {
    seed('inventory/lencol1_casal', { quantity: 10, reserved: 2 });
    seed('orders/aberto', { userId: 'cliente1', status: 'pending_payment', items, couponCode: 'BEMVINDO' });
    seed('orders/vencido', { userId: 'cliente1', status: 'payment_expired', items });
    seed('orders/entregue', { userId: 'cliente1', status: 'delivered', items });
    seed('orders/deOutra', { userId: 'cliente2', status: 'pending_payment', items });
    expect((await del()).status).toBe(200);
    expect(read('orders/aberto')?.status).toBe('cancelled');
    expect(read('orders/vencido')?.status).toBe('cancelled');
    expect(read('orders/entregue')?.status).toBe('delivered');
    expect(read('orders/deOutra')?.status).toBe('pending_payment');
    expect(read('inventory/lencol1_casal')).toMatchObject({ quantity: 10, reserved: 0 });
    expect(releaseCouponUse).toHaveBeenCalledWith('BEMVINDO', 'cliente1');
  });

  it('convidado (sem cadastro): não recebe e-mail de conta excluída', async () => {
    vi.mocked(adminAuth.getUser).mockResolvedValue({
      uid: 'cliente1',
      email: 'maria@example.com',
      emailVerified: true,
      providerData: [],
    } as never);
    expect((await del()).status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('e-mail não confirmado (cadastro direto no Firebase): não apaga os avise-me desse e-mail nem manda aviso', async () => {
    vi.mocked(adminAuth.getUser).mockResolvedValue({
      uid: 'cliente1',
      email: 'maria@example.com',
      emailVerified: false,
      providerData: [{}],
    } as never);
    expect((await del()).status).toBe(200);
    expect(read('restockRequests/r1')).toBeDefined();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(auth.deleteUser).toHaveBeenCalledWith('cliente1');
  });
});
