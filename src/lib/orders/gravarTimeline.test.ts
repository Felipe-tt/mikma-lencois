import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);

const { adminDb, read, resetDb, seed } = await import('@/app/api/__tests__/fakeFirestore');
const { anotarTimeline, timelineNoPedido } = await import('./gravarTimeline');

const ref = () => adminDb.collection('orders').doc('o1') as unknown as FirebaseFirestore.DocumentReference;
const AT = '2026-12-17T10:00:00.000Z';

describe('gravarTimeline', () => {
  beforeEach(() => {
    resetDb();
    seed('orders/o1', { userId: 'c1', status: 'cancelled', timeline: [] });
  });

  it('nota de operação: pedido fica com o resumo, a equipe com a nota inteira', async () => {
    await adminDb.runTransaction(async tx => {
      (tx as FirebaseFirestore.Transaction).update(ref(), {
        ...timelineNoPedido(tx as FirebaseFirestore.Transaction, ref(), {
          status: 'cancelled',
          at: AT,
          note: 'Estorno de R$ 10,00 feito por Ana',
        }),
      });
    });
    expect(read('orders/o1')?.timeline).toEqual([{ status: 'cancelled', at: AT, note: 'Estorno' }]);
    expect(read('orders/o1/interno/custos')?.timeline).toEqual([
      { status: 'cancelled', at: AT, note: 'Estorno de R$ 10,00 feito por Ana' },
    ]);
  });

  it('nota que o cliente pode ver: só no pedido', async () => {
    await adminDb.runTransaction(async tx => {
      (tx as FirebaseFirestore.Transaction).update(ref(), {
        ...timelineNoPedido(tx as FirebaseFirestore.Transaction, ref(), {
          status: 'delivered',
          at: AT,
          note: 'Confirmado pelo cliente',
        }),
      });
    });
    expect(read('orders/o1')?.timeline).toEqual([{ status: 'delivered', at: AT, note: 'Confirmado pelo cliente' }]);
    expect(read('orders/o1/interno/custos')).toBeUndefined();
  });

  it('evento só de operação (fora de transação): nada no histórico do pedido', async () => {
    await anotarTimeline(ref(), {
      status: 'cancelled',
      at: AT,
      note: 'Não foi possível cancelar a etiqueta AA123BR nos Correios.',
    });
    expect(read('orders/o1')?.timeline).toEqual([]);
    expect(read('orders/o1/interno/custos')?.timeline).toHaveLength(1);
  });
});
