import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn(async () => {}) }));
vi.mock('@/lib/push/notifySeller', () => ({ notifySeller: vi.fn(async () => {}) }));
vi.mock('@/lib/shipping/shippingLedger', () => ({ recordShippingCollected: vi.fn(async () => {}) }));
vi.mock('@/lib/nfe/service', () => ({ autoIssueNfe: vi.fn(async () => {}) }));
vi.mock('@/lib/orders/risk', () => ({ storeOrderRisk: vi.fn(async () => {}) }));
vi.mock('@/lib/orders/replacedOrder', () => ({ cancelOrdersReplacedBy: vi.fn(async () => {}) }));
vi.mock('@/lib/inventory/revalidarEstoque', () => ({ revalidarEstoque: () => {}, revalidarEstoqueDoPedido: () => {} }));
const { cpfInOtherAccount, cpfOwner, moveCpfOwner } = await import('./cpfDono');
const { couponCustomerUsage } = await import('./couponUsage');
const { confirmOrderPaid } = await import('./confirmPayment');
const { cpfBlindIndex } = await import('@/lib/platform/piiCrypto');
const { validateCoupon } = await import('@/lib/payments/orderPricing');

process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const CPF = '52998224725';
const HASH = cpfBlindIndex(CPF);

describe('dono do CPF (cpfDono)', () => {
  beforeEach(() => {
    resetDb();
  });

  it('pedido pago grava a dona do CPF uma vez; o segundo pagador não toma o lugar', async () => {
    seed('orders/p1', {
      userId: 'dona',
      status: 'pending_payment',
      cpfHash: HASH,
      items: [],
      payment: { method: 'pix' },
    });
    seed('orders/p2', {
      userId: 'outra',
      status: 'pending_payment',
      cpfHash: HASH,
      items: [],
      payment: { method: 'pix' },
    });
    expect(await confirmOrderPaid('p1', 'tx1', 'PIX')).toBe(true);
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('dona');
    expect(await confirmOrderPaid('p2', 'tx2', 'PIX')).toBe(true);
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('dona');
  });

  it('pedido pago sem CPF gravado não cria índice', async () => {
    seed('orders/p1', { userId: 'dona', status: 'pending_payment', items: [], payment: { method: 'pix' } });
    await confirmOrderPaid('p1', 'tx1', 'PIX');
    expect(read(`cpfDono/${HASH}`)).toBeUndefined();
  });

  it('índice: CPF da dona é de outra conta para todo mundo, menos para ela', async () => {
    seed(`cpfDono/${HASH}`, { uid: 'dona' });
    expect(await cpfInOtherAccount(CPF, 'atacante')).toBe(true);
    expect(await cpfInOtherAccount('529.982.247-25', 'dona')).toBe(false);
    // CPF sem compra paga em lugar nenhum: livre.
    expect(await cpfInOtherAccount('11144477735', 'atacante')).toBe(false);
  });

  it('compra paga antes do índice: acha pela conta com o mesmo CPF e grava o índice', async () => {
    seed('users/antiga', { cpfHash: HASH });
    seed('orders/velho', { userId: 'antiga', status: 'delivered', payment: { paidAt: 'ts' } });
    seed('users/atacante', { cpfHash: HASH });
    expect(await cpfOwner(HASH, 'atacante')).toBe('antiga');
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('antiga');
  });

  it('compra de convidado juntado a uma conta (CPF no pedido): a conta é a dona', async () => {
    seed('users/conta', { name: 'Conta' });
    seed('orders/velho', { userId: 'conta', status: 'shipped', cpfHash: HASH });
    expect(await cpfInOtherAccount(CPF, 'atacante')).toBe(true);
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('conta');
  });

  it('compra de conta já excluída (pedido sem perfil): não segura o CPF', async () => {
    seed('orders/velho', { userId: 'excluida', status: 'delivered', cpfHash: HASH });
    expect(await cpfInOtherAccount(CPF, 'nova')).toBe(false);
    expect(read(`cpfDono/${HASH}`)).toBeUndefined();
  });

  it('contas com o CPF mas sem compra paga: ninguém é dono', async () => {
    seed('users/a', { cpfHash: HASH });
    seed('orders/x', { userId: 'a', status: 'payment_expired' });
    expect(await cpfOwner(HASH, 'b')).toBeNull();
    expect(read(`cpfDono/${HASH}`)).toBeUndefined();
  });

  it('convidado dono do CPF juntado a uma conta: a conta passa a ser a dona', async () => {
    seed(`cpfDono/${HASH}`, { uid: 'convidado' });
    await moveCpfOwner(HASH, 'convidado', 'conta');
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('conta');
    // Dona que não é o convidado não muda.
    await moveCpfOwner(HASH, 'outro', 'atacante');
    expect(read(`cpfDono/${HASH}`)?.uid).toBe('conta');
  });
});

describe('limite do cupom por CPF com dona', () => {
  const KEY = `cpf_${HASH}`;
  const coupon = { code: 'BEMVINDO', active: true, type: 'percent', value: 10, maxUsesPerCustomer: 1 } as never;

  beforeEach(() => {
    resetDb();
    // Outra conta gravou o CPF da dona e usou o cupom.
    seed(`coupons/BEMVINDO/clientes/${KEY}`, { usos: 1 });
    seed('coupons/BEMVINDO/clientes/atacante', { usos: 1, chaves: [KEY] });
  });

  it('a dona não perde o cupom pelo uso de outra conta com o CPF dela', async () => {
    seed(`cpfDono/${HASH}`, { uid: 'dona' });
    const usage = await couponCustomerUsage('BEMVINDO', 'dona', undefined, false, [KEY]);
    expect(usage.uses).toBe(0);
    expect(validateCoupon(coupon, 10_000, new Date(), usage).valid).toBe(true);
  });

  it('a dona que já usou continua sem poder usar de novo', async () => {
    seed(`cpfDono/${HASH}`, { uid: 'dona' });
    seed('coupons/BEMVINDO/clientes/dona', { usos: 1, chaves: [KEY] });
    const usage = await couponCustomerUsage('BEMVINDO', 'dona', undefined, false, [KEY]);
    expect(validateCoupon(coupon, 10_000, new Date(), usage)).toMatchObject({
      valid: false,
      reason: 'Você já usou este cupom',
    });
  });

  it('conta que não é a dona soma os usos do CPF, sem dizer "você já usou"', async () => {
    seed(`cpfDono/${HASH}`, { uid: 'dona' });
    const usage = await couponCustomerUsage('BEMVINDO', 'nova', undefined, false, [KEY]);
    expect(usage).toMatchObject({ uses: 1, usesFromOtherAccount: true });
    const r = validateCoupon(coupon, 10_000, new Date(), usage);
    expect(r.valid).toBe(false);
    expect(r.reason).not.toMatch(/você/i);
  });

  it('sem dona: soma como antes (anti-fraude de contas novas)', async () => {
    const usage = await couponCustomerUsage('BEMVINDO', 'nova', undefined, false, [KEY]);
    expect(usage.uses).toBe(1);
  });
});
