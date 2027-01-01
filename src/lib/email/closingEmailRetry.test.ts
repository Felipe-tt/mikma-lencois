import { beforeEach, describe, expect, it, vi } from 'vitest';

import { read, resetDb, seed } from '@/test/fakeFirestore';

import { notifyOrderCancelled, notifyOrderRefunded, retryClosingEmails } from './cancelledEmail';

const sendEmail = vi.hoisted(() => vi.fn());
vi.mock('@/lib/firebase/admin', async () => (await import('@/test/fakeFirestore')).adminModule);
vi.mock('firebase-admin/firestore', async () => (await import('@/test/fakeFirestore')).firestoreModule);
vi.mock('@/lib/push/notifyInApp', () => ({ notifyInApp: async () => {} }));
vi.mock('@/lib/email/send', () => ({ emailEnabled: () => true, sendEmail }));

const order = { userId: 'u1', items: [], totalCents: 1000, status: 'cancelled' };

beforeEach(() => {
  resetDb();
  sendEmail.mockReset();
  seed('users/u1', { email: 'ana@exemplo.com', name: 'Ana' });
  seed('orders/o1', order);
});

describe('e-mail de cancelamento que não saiu', () => {
  it('fica anotado, sai na rodada seguinte e não repete', async () => {
    sendEmail.mockRejectedValueOnce(new Error('fora do ar'));
    await notifyOrderCancelled('o1', order, { refund: true, reason: 'Sem tecido' });
    expect(read('orders/o1')).toMatchObject({ closingEmailPending: { kind: 'cancelled' } });
    expect(await retryClosingEmails()).toEqual({ enviados: 1, erros: 0 });
    expect(sendEmail.mock.calls[1][0].text).toContain('Sem tecido');
    expect(read('orders/o1')!.closingEmailPending).toBeUndefined();
    expect(await retryClosingEmails()).toEqual({ enviados: 0, erros: 0 });
  });
  it('desiste depois de 3 dias', async () => {
    sendEmail.mockRejectedValue(new Error('fora do ar'));
    await notifyOrderCancelled('o1', order, { refund: false });
    await retryClosingEmails();
    expect(read('orders/o1')!.closingEmailPending).toBeTruthy();
    await retryClosingEmails(Date.now() + 4 * 86_400_000);
    expect(read('orders/o1')!.closingEmailPending).toBeUndefined();
  });
  it('pedido que voltou a valer não recebe "cancelado"', async () => {
    sendEmail.mockRejectedValueOnce(new Error('fora do ar'));
    await notifyOrderCancelled('o1', order, { refund: false });
    seed('orders/o1', { ...read('orders/o1'), status: 'paid' });
    await retryClosingEmails();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(read('orders/o1')!.closingEmailPending).toBeUndefined();
  });
  it('devolução de uma parte: o reenvio diz o valor da parte, e não o do pedido', async () => {
    seed('orders/o1', { ...order, status: 'delivered', totalCents: 30000 });
    sendEmail.mockRejectedValueOnce(new Error('fora do ar'));
    await notifyOrderRefunded('o1', { ...order, totalCents: 5000 }, 'cpf');
    await retryClosingEmails();
    expect(sendEmail.mock.calls[1][0].text).toContain('50,00');
    expect(sendEmail.mock.calls[1][0].text).not.toContain('300,00');
  });
});
