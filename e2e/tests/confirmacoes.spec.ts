import { test, expect, type Page } from '@playwright/test';

import { db, readOrder } from './db';
import { login, prepare } from './helpers';

/**
 * Diálogos de confirmação da página do pedido: "Cancelar" fecha o diálogo e
 * não faz nada. Um Cancelar que seguisse a ação cancelaria o pedido com
 * estorno, ou daria como entregue um pacote que não chegou.
 */
const EMAIL = 'desiste@e2e.mikma';
const PASSWORD = 'senha-e2e-123';
const item = {
  productId: 'p3',
  productName: 'Jogo de Cama King Malha Cinza',
  sku: 'p3_v1',
  variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
  quantity: 1,
  unitPrice: 39990,
};

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

/** Pedido da cliente direto no banco (a compra já é testada em compra.spec.ts). */
async function createOrder(status: 'paid' | 'shipped') {
  const user = (await db().collection('users').where('email', '==', EMAIL).limit(1).get()).docs[0];
  const now = new Date().toISOString();
  return db()
    .collection('orders')
    .add({
      userId: user.id,
      status,
      customerName: 'Lúcia Ramos',
      customerEmail: EMAIL,
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      shippingCents: 2190,
      delivery: {
        carrier: 'correios_pac',
        priceCents: 2190,
        ...(status === 'shipped' ? { trackingCode: 'AA123456789BR' } : {}),
      },
      selectedShipping: { carrier: 'correios_pac' },
      payment: { method: 'pix', txId: 'pix_char_confirmacoes', paidAt: now },
      createdAt: now,
      timeline: [{ status: 'paid', at: now }],
    });
}

/** Toca no botão de fechar do diálogo (Cancelar ou outro rótulo) e espera ele fechar. */
async function cancel(page: Page, label = 'Cancelar') {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: label, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // Tempo para uma chamada indevida ao servidor chegar ao banco.
  await page.waitForTimeout(1_500);
}

test('"Já recebi meu pedido": confirmar marca o pedido como entregue', async ({ page }) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('shipped');
  await login(page, EMAIL, PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await page.getByRole('button', { name: 'Já recebi meu pedido' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Já recebeu o pedido?');
  await page.getByRole('dialog').getByRole('button', { name: 'Já recebi' }).click();
  await expect.poll(async () => (await readOrder(orderRef.id)).status).toBe('delivered');
});

test('"Já recebeu o pedido?": Cancelar não marca como entregue', async ({ page }) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('shipped');
  await login(page, EMAIL, PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await page.getByRole('button', { name: 'Já recebi meu pedido' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Já recebeu o pedido?');
  await cancel(page);
  expect((await readOrder(orderRef.id)).status).toBe('shipped');
  await expect(page.getByRole('button', { name: 'Já recebi meu pedido' }).first()).toBeVisible();
});

test('"Desistir da compra?": Manter o pedido não pede a desistência, e "Manter o pedido?" com Cancelar segue desistindo', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('paid');
  await login(page, EMAIL, PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);

  // Cancelar na desistência: nada muda, o pedido segue.
  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  await expect(page.getByRole('dialog')).toContainText('Desistir da compra?');
  await cancel(page, 'Manter o pedido');
  expect((await orderRef.get()).get('cancelRequest')).toBeUndefined();
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toHaveCount(0);

  // Desiste de verdade e, no "Manter o pedido?", toca em Cancelar: a desistência fica.
  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Desistir da compra' }).click();
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Desistiu por engano? Manter o pedido' }).click();
  await expect(page.getByRole('dialog')).toContainText('Manter o pedido?');
  await cancel(page);
  expect((await orderRef.get()).get('cancelRequest')).toEqual({ at: expect.any(String) });
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toBeVisible();
  expect((await readOrder(orderRef.id)).status).toBe('paid');
});
