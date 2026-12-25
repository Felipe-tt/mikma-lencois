import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const {
  deleteLoginTicket,
  deletePasswordReset,
  getLoginChallengeSnap,
  getPasswordResetSnap,
  saveGuestProfile,
  savePasswordReset,
  updatePasswordReset,
} = await import('./repository.server');

describe('auth/repository.server', () => {
  beforeEach(() => resetDb());

  it('convidado: createdAt só no primeiro registro', async () => {
    await saveGuestProfile('g1', { uid: 'g1', email: 'a@b.com', guest: true });
    const createdAt = read('users/g1')!.createdAt;
    expect(createdAt).toBeTruthy();
    seed('users/g1', { ...read('users/g1'), createdAt: 'antes' });
    await saveGuestProfile('g1', { uid: 'g1', email: 'c@d.com', guest: true });
    expect(read('users/g1')).toMatchObject({ email: 'c@d.com', createdAt: 'antes' });
  });

  it('link de nova senha: grava, conta tentativa e apaga', async () => {
    await savePasswordReset('a@b.com', { email: 'a@b.com', token: 't', attempts: 0 });
    await updatePasswordReset('a@b.com', { attempts: 1 });
    expect((await getPasswordResetSnap('a@b.com')).data()).toMatchObject({ token: 't', attempts: 1 });
    await deletePasswordReset('a@b.com');
    expect((await getPasswordResetSnap('a@b.com')).exists).toBe(false);
  });

  it('confirmação de login: lê o desafio e apaga o ticket', async () => {
    seed('login_challenges/a@b.com', { confirmed: true });
    seed('login_tickets/h1', { email: 'a@b.com' });
    expect((await getLoginChallengeSnap('a@b.com')).data()).toEqual({ confirmed: true });
    await deleteLoginTicket('h1');
    expect(read('login_tickets/h1')).toBeUndefined();
  });
});
