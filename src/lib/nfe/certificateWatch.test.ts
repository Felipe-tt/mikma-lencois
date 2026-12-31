import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb } from '@/test/fakeFirestore';

const push = vi.fn(async (_p: { title: string }) => {});
const inApp = vi.fn(async (_n: { message: string }) => {});
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: push }));
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: inApp }));
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
const { watchCertificate } = await import('./certificateWatch');

const DAY = 86_400_000;
const validTo = Date.parse('2027-06-01T12:00:00.000Z');
const info = { titular: 'LOJA', cnpj: '', validTo: new Date(validTo).toISOString() } as never;
const at = (days: number, cert = info) => watchCertificate(cert, true, validTo + days * DAY);

describe('vencimento do certificado', () => {
  beforeEach(() => {
    resetDb();
    push.mockClear();
    inApp.mockClear();
  });

  it('avisa uma vez a 30 dias, a 7, na véspera e ao vencer', async () => {
    for (const day of [-60, -31, -29, -28, -6, -5, -0.5, -0.4]) expect((await at(day)).expired).toBe(false);
    expect(push).toHaveBeenCalledTimes(3);
    expect((await at(0.1)).expired).toBe(true);
    await at(0.2);
    await at(3);
    expect(push).toHaveBeenCalledTimes(4);
    expect(push.mock.lastCall![0].title).toBe('Certificado da nota fiscal venceu');
    await at(8);
    expect(inApp).toHaveBeenCalledTimes(5);
  });

  it('com o certificado novo, a fila volta até quando o velho venceu, por 30 dias', async () => {
    await at(1);
    expect(read('stats/nfe-cron')).toMatchObject({ certificadoVenceuEm: validTo });
    const next = { titular: 'LOJA', cnpj: '', validTo: new Date(validTo + 380 * DAY).toISOString() } as never;
    expect(await at(10, next)).toEqual({ expired: false, gapSince: validTo });
    expect(await at(31, next)).toEqual({ expired: false, gapSince: null });
  });
});
