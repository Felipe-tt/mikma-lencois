import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyIdToken = vi.fn();
const removePasskey = vi.fn();
vi.mock('@/lib/firebase/admin', () => ({ adminAuth: { verifyIdToken }, adminDb: {} }));
vi.mock('@/lib/auth/loginTicket', () => ({ requireTrustedLogin: async () => null }));
vi.mock('@/lib/auth/passkeys', () => ({ removePasskey, listPasskeys: vi.fn(), summarize: vi.fn() }));

const { DELETE } = await import('./route');

const ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const del = () =>
  DELETE(
    new NextRequest(`https://mikma.com.br/api/auth/passkey?id=${ID}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer t' },
    }),
  );

describe('DELETE /api/auth/passkey', () => {
  beforeEach(() => {
    verifyIdToken.mockReset();
    removePasskey.mockReset().mockResolvedValue(true);
  });

  it('equipe só com a senha não apaga passkey (depois cadastraria a própria como primeira)', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'v1', role: 'seller', firebase: { sign_in_provider: 'password' } });
    const res = await del();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('mfa_required');
    expect(removePasskey).not.toHaveBeenCalled();
  });

  it('equipe com a segunda etapa apaga', async () => {
    verifyIdToken.mockResolvedValue({
      uid: 'a1',
      role: 'admin',
      firebase: { sign_in_provider: 'custom' },
      passkey: true,
    });
    expect((await del()).status).toBe(200);
    expect(removePasskey).toHaveBeenCalledWith('a1', ID);
  });

  it('cliente com login confiável apaga a própria', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'c1', role: 'buyer', firebase: { sign_in_provider: 'password' } });
    expect((await del()).status).toBe(200);
    expect(removePasskey).toHaveBeenCalledWith('c1', ID);
  });
});
