import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  team: [] as string[],
  byUid: {} as Record<string, unknown>,
  pages: [] as unknown[][],
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: { collection: () => ({ where: () => ({ get: async () => ({ docs: state.team.map(id => ({ id })) }) }) }) },
  adminAuth: {
    getUsers: async (ids: Array<{ uid: string }>) => ({ users: ids.map(i => state.byUid[i.uid]).filter(Boolean) }),
    listUsers: async (_n: number, token?: string) => {
      const i = token ? Number(token) : 0;
      return { users: state.pages[i] ?? [], pageToken: i + 1 < state.pages.length ? String(i + 1) : undefined };
    },
  },
}));

const { adminEmails } = await import('./adminEmails');
const admin = (email: string, disabled = false) => ({ email, disabled, customClaims: { role: 'admin' } });

describe('adminEmails', () => {
  beforeEach(() => {
    state.team = [];
    state.byUid = {};
    state.pages = [];
  });

  it('acha admin que está depois da primeira página de contas', async () => {
    state.pages = [Array.from({ length: 3 }, () => ({ disabled: false })), [admin('Dona@Mikma.com.br')]];
    expect(await adminEmails()).toEqual(['dona@mikma.com.br']);
  });

  it('usa a coleção team, mas vale o claim da conta (rebaixado ou desativado fica de fora)', async () => {
    state.team = ['a', 'b', 'c'];
    state.byUid = {
      a: admin('ana@mikma.com.br'),
      b: { email: 'ex@mikma.com.br', disabled: false, customClaims: { role: 'seller' } },
      c: admin('saiu@mikma.com.br', true),
    };
    expect(await adminEmails()).toEqual(['ana@mikma.com.br']);
  });

  it('não repete quem aparece nas duas fontes', async () => {
    state.team = ['a'];
    state.byUid = { a: admin('ana@mikma.com.br') };
    state.pages = [[admin('ANA@mikma.com.br')]];
    expect(await adminEmails()).toEqual(['ana@mikma.com.br']);
  });
});
