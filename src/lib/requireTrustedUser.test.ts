import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyIdToken = vi.fn();
const requireTrustedLogin = vi.fn();
vi.mock('@/lib/firebase/admin', () => ({ adminAuth: { verifyIdToken }, adminDb: {} }));
vi.mock('@/lib/auth/loginTicket', () => ({ requireTrustedLogin }));

const { requireTrustedUser } = await import('./security');

const req = (auth?: string) =>
  new NextRequest('https://mikma.com.br/api/orders/x/cancel', auth ? { headers: { authorization: auth } } : {});

describe('requireTrustedUser', () => {
  beforeEach(() => {
    verifyIdToken.mockReset();
    requireTrustedLogin.mockReset();
  });

  it('devolve o token de quem entrou pelo site e confere revogação', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'c1' });
    requireTrustedLogin.mockResolvedValue(null);
    const out = await requireTrustedUser(req('Bearer t'));
    expect((out as { uid: string }).uid).toBe('c1');
    expect(verifyIdToken).toHaveBeenCalledWith('t', true);
  });

  it('recusa login que não passou pela checagem do site', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'c1' });
    requireTrustedLogin.mockResolvedValue(NextResponse.json({ code: 'login_check' }, { status: 403 }));
    const out = (await requireTrustedUser(req('Bearer t'))) as NextResponse;
    expect(out.status).toBe(403);
    expect((await out.json()).code).toBe('login_check');
  });

  it('sem token ou com token revogado pede para entrar de novo', async () => {
    expect(((await requireTrustedUser(req())) as NextResponse).status).toBe(401);
    verifyIdToken.mockRejectedValue(new Error('revoked'));
    const out = (await requireTrustedUser(req('Bearer t'))) as NextResponse;
    expect(out.status).toBe(401);
    expect(requireTrustedLogin).not.toHaveBeenCalled();
  });
});
