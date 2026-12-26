import { test, expect, type Page } from '@playwright/test';

import { db } from './db';
import { login, prepare } from './helpers';

/**
 * Depois da compra, pelo lado do cliente: a desistência abre com o foco no
 * botão que não desiste, a sessão expirada oferece Entrar sem sair da
 * página, o formulário de troca sobrevive a um recarregar e o pedido diz
 * quando chega (e o que fazer se passou do dia).
 */
const EMAIL = 'posvenda@e2e.mikma';
const PASSWORD = 'senha-e2e-123';
const item = {
  productId: 'p3',
  productName: 'Jogo de Cama King Malha Cinza',
  sku: 'p3_v1',
  variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
  quantity: 1,
  unitPrice: 39990,
};
const DAY = 86_400_000;

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

/** Pedido da cliente direto no banco (a compra já é testada em compra.spec.ts). */
async function createOrder(status: 'paid' | 'delivered', { paidDaysAgo = 0 } = {}) {
  const user = (await db().collection('users').where('email', '==', EMAIL).limit(1).get()).docs[0];
  const paidAt = new Date(Date.now() - paidDaysAgo * DAY).toISOString();
  return db()
    .collection('orders')
    .add({
      userId: user.id,
      status,
      customerName: 'Rosa Antunes',
      customerEmail: EMAIL,
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      shippingCents: 2190,
      delivery: {
        carrier: 'correios_pac',
        priceCents: 2190,
        estimatedDays: 5,
        ...(status === 'delivered' ? { deliveredAt: new Date().toISOString() } : {}),
      },
      selectedShipping: { carrier: 'correios_pac' },
      payment: { method: 'pix', txId: 'pix_char_posvenda', paidAt },
      createdAt: paidAt,
      timeline: [{ status: status === 'delivered' ? 'delivered' : 'paid', at: paidAt }],
    });
}

async function openOrder(page: Page, id: string) {
  await page.goto(`/pedidos/${id}`);
  await expect(page.getByRole('heading', { name: /^Pedido #/ })).toBeVisible();
}

test('desistir: o foco abre em "Manter o pedido" e um Enter não desiste', async ({ page }) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('paid');
  await login(page, EMAIL, PASSWORD);
  await openOrder(page, orderRef.id);
  await expect(page.getByText(/^Previsão de entrega: até /)).toBeVisible();

  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Desistir da compra?');
  await expect(dialog.getByRole('button', { name: 'Manter o pedido' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect((await orderRef.get()).get('cancelRequest')).toBeUndefined();
});

test('sessão expirada no meio: Entrar abre o login ali mesmo e a ação segue', async ({ page }) => {
  test.setTimeout(150_000);
  const orderRef = await createOrder('paid');
  await login(page, EMAIL, PASSWORD);
  await openOrder(page, orderRef.id);

  // A primeira tentativa volta como o servidor responde a uma sessão revogada.
  let refused = false;
  await page.route(`**/api/orders/${orderRef.id}/desistir`, async route => {
    if (refused || route.request().method() !== 'POST') return route.fallback();
    refused = true;
    await route.fulfill({ status: 401, json: { error: 'Sua sessão expirou. Entre de novo.' } });
  });
  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Desistir da compra' }).click();
  const alert = page.getByRole('alert').filter({ hasText: 'Sua sessão expirou' });
  await expect(alert).toBeVisible();

  await alert.getByRole('button', { name: 'Entrar' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('continue de onde parou');
  await modal.locator('#modal-login-email').fill(EMAIL);
  await modal.locator('#modal-login-senha').fill(PASSWORD);
  await modal.locator('form button[type=submit]').last().click();
  // Entrou: o login fecha, o aviso some e a pessoa continua na mesma página.
  await expect(modal).toHaveCount(0, { timeout: 30_000 });
  await expect(alert).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(`/pedidos/${orderRef.id}`);

  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Desistir da compra' }).click();
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toBeVisible();
});

test('troca: recarregar a página não apaga o formulário, e a devolução diz quando o dinheiro volta', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('delivered');
  await login(page, EMAIL, PASSWORD);
  await openOrder(page, orderRef.id);

  await page.getByRole('button', { name: /Pedir troca ou devolução/ }).click();
  const form = page.getByRole('region', { name: 'Pedir troca ou devolução' });
  await form.getByRole('radio', { name: 'Devolver' }).click();
  await form.getByRole('radio', { name: 'Cor diferente da foto' }).click();
  await form.getByRole('textbox').fill('Na foto parecia cinza claro.');
  await expect(form).toContainText('Quando as peças chegarem e forem conferidas, devolvemos o dinheiro na hora');

  await page.reload();
  await expect(form).toBeVisible();
  await expect(form.getByRole('radio', { name: 'Devolver' })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByRole('radio', { name: 'Cor diferente da foto' })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByRole('textbox')).toHaveValue('Na foto parecia cinza claro.');
  if (process.env.E2E_SHOTS) await form.screenshot({ path: 'test-results/pos-venda-troca.png' });
});

test('passou da previsão: o pedido diz o que fazer', async ({ page }) => {
  test.setTimeout(120_000);
  const orderRef = await createOrder('paid', { paidDaysAgo: 20 });
  await login(page, EMAIL, PASSWORD);
  await openOrder(page, orderRef.id);
  await expect(page.getByText(/^A previsão era até .*, e o pedido ainda não chegou/)).toBeVisible();
  await expect(page.getByText(/^Previsão de entrega:/)).toHaveCount(0);
});
