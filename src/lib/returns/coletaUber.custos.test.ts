import { describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));
vi.mock('./avisarCliente', () => ({ avisarCliente: vi.fn(async () => {}) }));
const { aplicarStatusColeta } = await import('./coletaUber');

describe('aplicarStatusColeta e os custos internos da troca', () => {
  it('Uber cancelou: o custo da corrida sai junto com a coleta', async () => {
    resetDb();
    seed('returns/r1', { orderId: 'o1', coletaUber: { deliveryId: 'c1' } });
    seed('returns/r1/interno/custos', { coletaDeliveryId: 'c1', coletaFeeCents: 1500, coletaSandbox: false });
    expect(await aplicarStatusColeta('c1', 'canceled')).toBe(true);
    expect(read('returns/r1')).not.toHaveProperty('coletaUber');
    expect(read('returns/r1/interno/custos')).toBeUndefined();
  });

  it('andamento normal não mexe no custo', async () => {
    resetDb();
    seed('returns/r1', { orderId: 'o1', coletaUber: { deliveryId: 'c1' } });
    seed('returns/r1/interno/custos', { coletaDeliveryId: 'c1', coletaFeeCents: 1500, coletaSandbox: false });
    expect(await aplicarStatusColeta('c1', 'pickup')).toBe(true);
    expect(read('returns/r1/interno/custos')).toMatchObject({ coletaFeeCents: 1500 });
  });
});
