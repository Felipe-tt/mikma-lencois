import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyIdToken = vi.fn();
vi.mock('@/lib/firebase/admin', () => ({ adminAuth: { verifyIdToken }, adminDb: {} }));

const { requireStaff } = await import('./security');

const req = (auth?: string) =>
  new NextRequest('https://mikma.com.br/api/painel/x', auth ? { headers: { authorization: auth } } : {});
const withPasskey = {
  mfaOk: ['f1'],
  firebase: { sign_in_provider: 'password', sign_in_second_factor: 'totp', second_factor_identifier: 'f1' },
};

describe('requireStaff', () => {
  beforeEach(() => {
    verifyIdToken.mockReset();
  });

  it('devolve o token da equipe com a segunda etapa e confere revogação', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'v1', role: 'seller', ...withPasskey });
    const out = await requireStaff(req('Bearer t'));
    expect(out).not.toBeInstanceOf(NextResponse);
    expect((out as { uid: string }).uid).toBe('v1');
    expect(verifyIdToken).toHaveBeenCalledWith('t', true);
  });

  it('recusa equipe só com a senha', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'v1', role: 'admin', firebase: { sign_in_provider: 'password' } });
    const out = (await requireStaff(req('Bearer t'))) as NextResponse;
    expect(out.status).toBe(403);
    expect((await out.json()).code).toBe('mfa_required');
  });

  it('recusa cliente', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'c1', role: '', ...withPasskey });
    expect(((await requireStaff(req('Bearer t'))) as NextResponse).status).toBe(403);
  });

  it('recusa sem token ou com token inválido', async () => {
    expect(((await requireStaff(req())) as NextResponse).status).toBe(401);
    verifyIdToken.mockRejectedValue(new Error('revoked'));
    expect(((await requireStaff(req('Bearer t'))) as NextResponse).status).toBe(401);
  });
});
