import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/admin', () => ({ adminDb: {} }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn() }));
vi.mock('./notifyCustomer', () => ({ notifyCustomer: vi.fn() }));

const { pickupEffect } = await import('./uberPickup');
const now = '2026-11-12T10:00:00.000Z';

describe('efeitoDaColeta', () => {
  it('entregador pegou o pacote: grava a coleta e avisa a loja', () => {
    expect(pickupEffect('pickup_complete', {}, now)).toMatchObject({
      tipo: 'atualiza',
      campos: { coletadoEm: now },
      push: expect.any(String),
    });
  });
  it('chegou na loja: grava e manda o e-mail "chegou"', () => {
    expect(pickupEffect('delivered', { coletadoEm: 'x' }, now)).toMatchObject({
      tipo: 'atualiza',
      campos: { entregueEm: now },
      aviso: 'chegou',
    });
  });
  it('repetido ou depois de entregue: nada', () => {
    expect(pickupEffect('pickup', { status: 'pickup' }, now)).toEqual({ tipo: 'nada' });
    expect(pickupEffect('canceled', { entregueEm: 'x' }, now)).toEqual({ tipo: 'nada' });
  });
  it('cancelada pela Uber: libera para chamar outro entregador', () => {
    expect(pickupEffect('canceled', {}, now).tipo).toBe('cancelada');
    expect(pickupEffect('returned', { coletadoEm: 'x' }, now).tipo).toBe('cancelada');
  });
});
