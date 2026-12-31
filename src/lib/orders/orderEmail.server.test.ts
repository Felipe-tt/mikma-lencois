import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';
import type { Order } from '@/types';

vi.mock('server-only', () => ({}));
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('@/lib/settings/settings', () => ({ getSettings: async () => ({ storeAddress: 'Rua da Loja' }) }));
vi.mock('@/lib/auth/guestAccess', () => ({ GUEST_EMAIL_LINK_TTL_MS: 1, guestOrderLink: () => undefined }));
const sendEmail = vi.fn(async (..._a: unknown[]) => ({}));
vi.mock('@/lib/email/send', () => ({ sendEmail }));
const notifyInApp = vi.fn(async (..._a: unknown[]) => {});
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp }));

const { retryOrderEmails, sendOrderEmail } = await import('./orderEmail.server');

const HOUR = 3_600_000;
const order = (over: Record<string, unknown> = {}) =>
  ({
    id: 'pedido-12345678',
    userId: 'u1',
    status: 'paid',
    items: [{ productId: 'p1', productName: 'Lençol', sku: 'p1_v1', quantity: 1, unitPrice: 10000 }],
    totalCents: 10000,
    payment: { method: 'pix', txId: 't' },
    delivery: { carrier: 'correios_pac' },
    ...over,
  }) as unknown as Order;
const save = (o: Order) => seed('orders/pedido-12345678', o as unknown as Record<string, unknown>);
const pending = () => read('orders/pedido-12345678')?.emailPending as { kind: string; at: string } | undefined;

describe('e-mail do pedido', () => {
  beforeEach(() => {
    resetDb();
    sendEmail.mockReset().mockResolvedValue({});
    notifyInApp.mockClear();
    seed('users/u1', { email: 'maria@example.com', name: 'Maria Souza' });
  });

  it('saiu na hora: nada fica pendente', async () => {
    save(order());
    expect(await sendOrderEmail(order(), 'paid')).toEqual({ sent: true, error: null });
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: 'maria@example.com' });
    expect(pending()).toBeUndefined();
  });

  it('falhou: fica anotado e a rotina manda depois, uma vez só', async () => {
    save(order());
    sendEmail.mockRejectedValueOnce(new Error('fora do ar'));
    expect((await sendOrderEmail(order(), 'paid')).sent).toBe(false);
    expect(pending()?.kind).toBe('paid');
    expect(await retryOrderEmails()).toEqual({ enviados: 1, erros: 0 });
    expect(pending()).toBeUndefined();
    expect(await retryOrderEmails()).toEqual({ enviados: 0, erros: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('o pedido já andou: o aviso velho não sai', async () => {
    save(order({ status: 'shipped', emailPending: { kind: 'preparing', at: new Date().toISOString() } }));
    expect(await retryOrderEmails()).toEqual({ enviados: 0, erros: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(pending()).toBeUndefined();
  });

  it('continua fora do ar: tenta por 3 dias e só então avisa a equipe', async () => {
    const at = Date.now();
    save(order({ emailPending: { kind: 'paid', at: new Date(at).toISOString() } }));
    sendEmail.mockRejectedValue(new Error('fora do ar'));
    await retryOrderEmails(at + HOUR);
    expect(pending()).toBeDefined();
    expect(notifyInApp).not.toHaveBeenCalled();
    await retryOrderEmails(at + 73 * HOUR);
    expect(pending()).toBeUndefined();
    expect(notifyInApp).toHaveBeenCalledTimes(1);
  });

  it('endereço que não existe: avisa a equipe já na primeira', async () => {
    save(order({ emailPending: { kind: 'paid', at: new Date().toISOString() } }));
    sendEmail.mockRejectedValue(Object.assign(new Error('inválido'), { code: 'validation_error' }));
    await retryOrderEmails();
    expect(notifyInApp).toHaveBeenCalledTimes(1);
    expect(pending()).toBeUndefined();
  });

  it('retirada pronta reenvia como "pronto", não como "separando"', async () => {
    save(
      order({
        status: 'preparing',
        delivery: { carrier: 'pickup', readyAt: new Date().toISOString() },
        emailPending: { kind: 'ready', at: new Date().toISOString() },
      }),
    );
    expect((await retryOrderEmails()).enviados).toBe(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ subject: expect.stringMatching(/retir/i) });
  });
});
