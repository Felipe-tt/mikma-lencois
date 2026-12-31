import { expect, test } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: pedido de quem quer desistir não manda separar, nem na lista nem no pedido', async ({ page }) => {
  const id = 'e2e-desiste-lista';
  const ref = db().doc(`orders/${id}`);
  await ref.set({
    userId: 'desiste-lista',
    customerName: 'Cliente Desistente',
    status: 'paid',
    totalCents: 1_000,
    items: [],
    createdAt: new Date().toISOString(),
    payment: { method: 'pix', txId: 'tx-desiste-lista', paidAt: new Date() },
    delivery: { carrier: 'pickup' },
    timeline: [],
  });
  try {
    await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
    await page.goto('/painel/pedidos?status=paid');
    const row = page.getByText('Cliente Desistente').first();
    await expect(row).toBeVisible();
    await ref.update({ cancelRequest: { at: new Date().toISOString() } });
    await expect(page.getByText('O cliente quer desistir.')).toBeVisible();
    await page.getByRole('link', { name: `Ver pedido #${id.slice(-8).toUpperCase()}` }).click();
    await page.waitForURL(new RegExp(id));
    await expect(page.getByRole('button', { name: /Cancelar/ }).first()).toBeVisible();
    await expect(page.getByText('Próximo passo: separar as peças')).toHaveCount(0);
  } finally {
    await ref.delete();
  }
});

test('painel: cancelar pedido já estornado não pede outro estorno', async ({ page }) => {
  const id = 'e2e-ja-estornado';
  const ref = db().doc(`orders/${id}`);
  await ref.set({
    userId: 'ja-estornado',
    customerName: 'Cliente Estornado',
    status: 'paid',
    totalCents: 1_000,
    items: [],
    createdAt: new Date().toISOString(),
    payment: {
      method: 'pix',
      txId: 'tx-ja-estornado',
      paidAt: new Date(),
      refundStatus: 'done',
      refundedAt: new Date(),
    },
    delivery: { carrier: 'pickup' },
    timeline: [],
  });
  let refunds = 0;
  await page.route('**/api/orders/*/refund', route => {
    refunds++;
    return route.abort();
  });
  try {
    await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
    await page.goto(`/painel/pedidos/${id}`);
    await page
      .getByRole('button', { name: /Cancelar/ })
      .first()
      .click();
    const ask = page.getByRole('dialog', { name: 'Cancelar este pedido?' });
    await expect(ask.getByText('O dinheiro já foi devolvido ao cliente.', { exact: false })).toBeVisible();
    await ask.getByRole('button', { name: 'Cancelar pedido', exact: true }).click();
    await expect(page.getByText(/R\$\s10,00 devolvidos ao cliente/)).toBeVisible();
    expect((await ref.get()).get('payment.refundStatus')).toBe('done');
    expect(refunds).toBe(0);
  } finally {
    await ref.delete();
  }
});
