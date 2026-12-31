import { expect, test } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: pedido de quem quer desistir não manda separar, nem pela tela nem pelo servidor', async ({ page }) => {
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
    await page.getByRole('button', { name: 'Comecei a separar' }).first().click();
    await expect(page.getByText('O cliente pediu para desistir da compra.', { exact: false }).first()).toBeVisible();
    expect((await ref.get()).get('status')).toBe('paid');
  } finally {
    await ref.delete();
  }
});
