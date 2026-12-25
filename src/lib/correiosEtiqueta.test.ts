import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/settings', () => ({
  getSettings: vi.fn(async () => ({ nfeEnvironment: 'homologacao', defaultItemWeightKg: 1 })),
}));

const createPrePostagem = vi.fn();
const cancelPrePostagem = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/correiosPrepostagem', async orig => ({
  ...(await orig<typeof import('@/lib/correiosPrepostagem')>()),
  createPrePostagem: (...a: unknown[]) => createPrePostagem(...a),
  cancelPrePostagem: (...a: unknown[]) => cancelPrePostagem(...a),
  buildPrePostagem: () => ({}),
  prePostagemProblems: () => [],
  remetenteFrom: () => ({}),
}));

import { read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';
const { generateLabel } = await import('./correiosEtiqueta');

const items = [{ productId: 'p1', sku: 'p1_casal', quantity: 1 }];

describe('generateLabel', () => {
  beforeEach(() => {
    resetDb();
    createPrePostagem.mockReset();
    cancelPrePostagem.mockClear();
    seed('orders/pedido1', { status: 'preparing', items, delivery: { carrier: 'correios_pac' } });
  });

  it('grava a etiqueta no pedido em separação', async () => {
    createPrePostagem.mockResolvedValue({ id: 'pp1', codigoObjeto: 'AB123456789BR' });
    const pre = await generateLabel('pedido1', true);
    expect(pre.codigoObjeto).toBe('AB123456789BR');
    const delivery = read('orders/pedido1')?.delivery as Record<string, unknown>;
    expect((delivery.prePostagem as { id: string }).id).toBe('pp1');
    expect(delivery.prePostagemLock).toBeUndefined();
    expect(cancelPrePostagem).not.toHaveBeenCalled();
  });

  it('pedido cancelado enquanto os Correios respondiam: não grava e cancela a etiqueta', async () => {
    createPrePostagem.mockImplementation(async () => {
      // Outra pessoa da equipe cancela o pedido no meio da chamada.
      seed('orders/pedido1', { ...read('orders/pedido1'), status: 'cancelled' });
      return { id: 'pp1', codigoObjeto: 'AB123456789BR' };
    });
    await expect(generateLabel('pedido1', true)).rejects.toMatchObject({ status: 409 });
    const delivery = read('orders/pedido1')?.delivery as Record<string, unknown>;
    expect(delivery.prePostagem).toBeUndefined();
    expect(delivery.prePostagemLock).toBeUndefined();
    expect(cancelPrePostagem).toHaveBeenCalledWith('pp1');
  });

  it('se os Correios recusarem o cancelamento, a mensagem diz qual etiqueta cancelar', async () => {
    createPrePostagem.mockImplementation(async () => {
      seed('orders/pedido1', { ...read('orders/pedido1'), status: 'cancelled' });
      return { id: 'pp1', codigoObjeto: 'AB123456789BR' };
    });
    cancelPrePostagem.mockRejectedValueOnce(new Error('fora do ar'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(generateLabel('pedido1', true)).rejects.toThrow('AB123456789BR');
  });

  it('erro dos Correios solta a trava', async () => {
    createPrePostagem.mockRejectedValue(new Error('timeout'));
    await expect(generateLabel('pedido1', true)).rejects.toThrow('timeout');
    expect((read('orders/pedido1')?.delivery as Record<string, unknown>).prePostagemLock).toBeUndefined();
  });

  it('pedido fora da separação: recusa sem chamar os Correios', async () => {
    seed('orders/pedido1', { status: 'cancelled', items, delivery: { carrier: 'correios_pac' } });
    await expect(generateLabel('pedido1', true)).rejects.toMatchObject({ status: 409 });
    expect(createPrePostagem).not.toHaveBeenCalled();
  });
});
