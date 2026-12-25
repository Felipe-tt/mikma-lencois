import { describe, expect, it, vi } from 'vitest';

const { where, del, commit } = vi.hoisted(() => ({ where: vi.fn(), del: vi.fn(), commit: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({
  adminAuth: {},
  adminDb: {
    collection: () => ({ where }),
    batch: () => ({ delete: del, commit }),
  },
}));
const { forgetPasskeys } = await import('./passkeys');

describe('forgetPasskeys (conta apagada)', () => {
  it('apaga todas as passkeys da conta', async () => {
    const docs = [{ ref: 'p1' }, { ref: 'p2' }];
    const limit = vi.fn(() => ({ get: async () => ({ empty: false, size: 2, docs }) }));
    where.mockReturnValue({ limit });
    expect(await forgetPasskeys('u1')).toBe(2);
    expect(where).toHaveBeenCalledWith('uid', '==', 'u1');
    expect(del.mock.calls).toEqual([['p1'], ['p2']]);
    expect(commit).toHaveBeenCalledOnce();
  });

  it('sem passkey não grava nada', async () => {
    commit.mockClear();
    where.mockReturnValue({ limit: () => ({ get: async () => ({ empty: true, size: 0, docs: [] }) }) });
    expect(await forgetPasskeys('u2')).toBe(0);
    expect(commit).not.toHaveBeenCalled();
  });
});
