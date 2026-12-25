import type { DocumentReference } from 'firebase-admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { adminDb, paths, read, resetDb, seed } from '@/app/api/__tests__/fakeFirestore';

import {
  DEFAULT_MAX_RESERVED_UNITS,
  maxReservedUnits,
  nearReservedLimit,
  reservedUnitsMessage,
  unitsOf,
} from './reservedUnits';

vi.mock('firebase-admin/firestore', async () => (await import('@/app/api/__tests__/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/app/api/__tests__/fakeFirestore')).adminModule);
vi.mock('@/lib/revalidarEstoque', () => ({ revalidarEstoque: () => {} }));

const { reserveStockAndCreateOrder } = await import('./placeOrder');

type Opts = Parameters<typeof reserveStockAndCreateOrder>[0];

/** Pedido novo de `quantity` peças do SKU, da conta `uid` (CPF opcional). */
function novoPedido(uid: string, sku: string, quantity: number, opts: { cpf?: string; limit?: number } = {}) {
  const orderRef = adminDb.collection('orders').doc(`ord_${uid}_${sku}`) as unknown as DocumentReference;
  const items = [{ productId: sku.split('_')[0], sku, quantity }];
  return reserveStockAndCreateOrder({
    uid,
    cart: {
      sanitizedItems: items,
      verifiedItems: [],
      productMap: {},
      productsCents: 10_000 * quantity,
      totalWeightKg: 1,
      cartCouponCode: null,
    } as unknown as Opts['cart'],
    coupon: {
      couponDiscountCents: 0,
      couponCode: null,
      couponPaidBefore: false,
      couponKeys: opts.cpf ? [`cpf_${opts.cpf}`] : [],
    },
    orderRef,
    order: { userId: uid, status: 'pending_payment', items },
    maxReservedUnits: opts.limit ?? 30,
  });
}

const pendente = (userId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
  userId,
  status: 'pending_payment',
  items: [{ productId: 'velho', sku: 'velho_casal', quantity }],
  ...extra,
});

describe('teto de peças reservadas: contas', () => {
  it('padrão de 30; vazio, zero, fração ou absurdo voltam para o padrão', () => {
    expect(DEFAULT_MAX_RESERVED_UNITS).toBe(30);
    for (const v of [undefined, null, '', 0, -5, 2.5, 'abc', 5000]) expect(maxReservedUnits(v), String(v)).toBe(30);
    expect(maxReservedUnits(12)).toBe(12);
    expect(maxReservedUnits('50')).toBe(50);
  });

  it('soma as quantidades e ignora lixo', () => {
    expect(unitsOf([{ quantity: 2 }, { quantity: 3 }])).toBe(5);
    expect(unitsOf([{ quantity: -4 }, { quantity: 'x' }, null, { quantity: 1 }])).toBe(1);
    expect(unitsOf(undefined)).toBe(0);
  });

  it('avisa perto do teto, não antes', () => {
    expect(nearReservedLimit(23, 30)).toBe(false);
    expect(nearReservedLimit(24, 30)).toBe(true);
    expect(nearReservedLimit(40, 30)).toBe(true);
    expect(nearReservedLimit(0, 3)).toBe(false);
    expect(nearReservedLimit(1, 3)).toBe(true);
  });

  it('mensagem diz o teto e o que fazer', () => {
    const comPendente = reservedUnitsMessage(30, 25, 6);
    expect(comPendente).toContain('até 30 peças');
    expect(comPendente).toContain('25 peças em pedidos não pagos');
    expect(comPendente).toContain('Pague ou cancele o pedido pendente');
    expect(comPendente).toContain('WhatsApp');
    const sozinho = reservedUnitsMessage(30, 0, 31);
    expect(sozinho).toContain('Este pedido tem 31 peças');
    expect(sozinho).not.toContain('Pague ou cancele');
    expect(reservedUnitsMessage(1, 1, 1)).toContain('até 1 peça reservada');
  });
});

describe('teto de peças reservadas: na transação do pedido', () => {
  beforeEach(() => {
    resetDb();
    for (const sku of ['a_casal', 'b_casal', 'c_casal']) seed(`inventory/${sku}`, { quantity: 100, reserved: 0 });
  });

  it('dentro do teto: cria o pedido, reserva e grava a trava da conta e do CPF', async () => {
    seed('orders/antigo', pendente('u1', 10));
    expect(await novoPedido('u1', 'a_casal', 20, { cpf: 'h1' })).toBeNull();
    expect(read('inventory/a_casal')?.reserved).toBe(20);
    expect(read('orders/ord_u1_a_casal')).toBeDefined();
    expect(paths('reservaCliente/').sort()).toEqual(['reservaCliente/cpf_h1', 'reservaCliente/u1']);
    expect(read('reservaCliente/u1')).toHaveProperty('expireAt');
  });

  it('passaria do teto com o pendente: 409 com o código, sem reservar nem criar pedido', async () => {
    seed('orders/antigo', pendente('u1', 25));
    const res = await novoPedido('u1', 'a_casal', 6);
    expect(res?.status).toBe(409);
    const body = await res!.json();
    expect(body.code).toBe('RESERVED_UNITS_LIMIT');
    expect(body.error).toContain('25 peças em pedidos não pagos');
    expect(read('inventory/a_casal')?.reserved).toBe(0);
    expect(read('orders/ord_u1_a_casal')).toBeUndefined();
  });

  it('pedido sozinho acima do teto: recusado e manda falar com a loja', async () => {
    const res = await novoPedido('u1', 'a_casal', 31);
    expect(res?.status).toBe(409);
    expect((await res!.json()).error).toContain('Este pedido tem 31 peças');
  });

  it('exatamente no teto passa; teto do painel vale', async () => {
    seed('orders/antigo', pendente('u1', 24));
    expect(await novoPedido('u1', 'a_casal', 6)).toBeNull();
    expect((await novoPedido('u1', 'b_casal', 1))?.status).toBe(409);
    expect(await novoPedido('u1', 'b_casal', 1, { limit: 31 })).toBeNull();
  });

  it('pedido pago, cancelado ou vencido não conta', async () => {
    seed('orders/pago', pendente('u1', 30, { status: 'paid' }));
    seed('orders/cancelado', pendente('u1', 30, { status: 'cancelled' }));
    seed('orders/vencido', pendente('u1', 30, { status: 'payment_expired' }));
    expect(await novoPedido('u1', 'a_casal', 30)).toBeNull();
  });

  it('troca de conta com o mesmo CPF: soma os pendentes da outra conta', async () => {
    seed('orders/daOutra', pendente('u2', 25, { cpfHash: 'h1' }));
    expect((await novoPedido('u1', 'a_casal', 6, { cpf: 'h1' }))?.status).toBe(409);
    // CPF diferente não soma.
    expect(await novoPedido('u1', 'a_casal', 6, { cpf: 'h9' })).toBeNull();
  });

  it('dona do CPF: pedidos não pagos de outra conta com o CPF dela não a travam', async () => {
    // Quem sabe o CPF da dona grava no próprio perfil e abre pedidos sem pagar.
    seed('cpfDono/h1', { uid: 'dona' });
    seed('orders/atacante', pendente('atacante', 30, { cpfHash: 'h1' }));
    expect(await novoPedido('dona', 'a_casal', 6, { cpf: 'h1' })).toBeNull();
    // Os pedidos dela mesma continuam contando.
    expect((await novoPedido('dona', 'b_casal', 25, { cpf: 'h1' }))?.status).toBe(409);
  });

  it('conta que não é a dona continua somando o CPF (dona inclusa), sem dizer "você já tem"', async () => {
    seed('cpfDono/h1', { uid: 'dona' });
    seed('orders/daDona', pendente('dona', 25, { cpfHash: 'h1' }));
    const res = await novoPedido('outra', 'a_casal', 6, { cpf: 'h1' });
    expect(res?.status).toBe(409);
    const msg = (await res!.json()).error as string;
    expect(msg).not.toMatch(/você já tem|seus pedidos/i);
    // Nada de quantas peças a outra conta reservou.
    expect(msg).not.toContain('25');
    expect(msg).toContain('WhatsApp');
  });

  it('dois pedidos ao mesmo tempo da mesma conta não passam do teto juntos', async () => {
    const results = await Promise.all([novoPedido('u1', 'a_casal', 20), novoPedido('u1', 'b_casal', 20)]);
    expect(results.filter(r => r === null)).toHaveLength(1);
    const reserved = (read('inventory/a_casal')?.reserved as number) + (read('inventory/b_casal')?.reserved as number);
    expect(reserved).toBe(20);
    expect(paths('orders/')).toHaveLength(1);
  });

  it('duas contas com o mesmo CPF ao mesmo tempo também não', async () => {
    const results = await Promise.all([
      novoPedido('u1', 'a_casal', 20, { cpf: 'h1' }),
      novoPedido('u2', 'b_casal', 20, { cpf: 'h1' }),
    ]);
    expect(results.filter(r => r === null)).toHaveLength(1);
    expect(paths('orders/')).toHaveLength(1);
  });

  it('contas diferentes ao mesmo tempo seguem cada uma com o seu teto', async () => {
    const results = await Promise.all([novoPedido('u1', 'a_casal', 20), novoPedido('u2', 'b_casal', 20)]);
    expect(results).toEqual([null, null]);
  });
});
