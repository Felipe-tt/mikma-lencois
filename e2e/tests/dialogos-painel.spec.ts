import { test, expect, type Page } from '@playwright/test';

import { db, forgetPasskeys, readOrder } from './db';
import { prepare, staffLogin } from './helpers';

/**
 * Confirmações do painel, no celular. Na ação perigosa (botão vermelho) o
 * diálogo abre com o foco no botão seguro: um Enter ou um toque sem querer
 * não cancela nem apaga nada. E dar o pedido como entregue, ou a retirada
 * na loja, pergunta antes (antes ia com um toque e mandava e-mail).
 */
const STAFF = 'equipe10@e2e.mikma';
const item = {
  productId: 'p3',
  productName: 'Jogo de Cama King Malha Cinza',
  sku: 'p3_v1',
  variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
  quantity: 1,
  unitPrice: 39990,
};

test.beforeEach(async ({ context, page }) => {
  await prepare(context);
  await page.setViewportSize({ width: 390, height: 844 });
});

async function createOrder(status: 'paid' | 'preparing' | 'shipped', carrier: string) {
  const user = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const now = new Date().toISOString();
  return db()
    .collection('orders')
    .add({
      userId: user.id,
      status,
      customerName: 'Lúcia Ramos',
      customerEmail: 'cliente@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      shippingCents: 2190,
      delivery: {
        carrier,
        priceCents: 2190,
        ...(status === 'shipped' ? { trackingCode: 'JD123456789012' } : {}),
      },
      selectedShipping: { carrier },
      // Pago por fora: cancelar não chama o estorno.
      payment: { method: 'pix', paidAt: now, confirmedManually: true },
      createdAt: now,
      timeline: [{ status: 'paid', at: now }],
    });
}

async function openDialog(page: Page, button: string, message: string) {
  await page.getByRole('button', { name: button, exact: true }).click();
  // Pelo nome: o menu do painel (gaveta fechada) também é um dialog.
  const dialog = page.getByRole('dialog', { name: message });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('painel: ação perigosa abre no botão seguro e entregue pergunta antes', async ({ page }) => {
  test.setTimeout(180_000);
  const paid = await createOrder('paid', 'jadlog_package');
  const shipped = await createOrder('shipped', 'jadlog_package');
  const pickup = await createOrder('preparing', 'pickup');
  await forgetPasskeys(STAFF);
  await staffLogin(page, STAFF, 'senha-e2e-123');

  // Cancelar o pedido: foco no "Não cancelar"; Enter fecha sem cancelar.
  await page.goto(`/painel/pedidos/${paid.id}`);
  let dialog = await openDialog(page, 'Cancelar este pedido', 'Cancelar este pedido?');
  const safe = dialog.getByRole('button', { name: 'Não cancelar' });
  await expect(safe).toBeFocused();
  // O seguro vem primeiro (em cima, no celular).
  const order = await dialog.getByRole('button').allTextContents();
  expect(order.indexOf('Não cancelar')).toBeLessThan(order.indexOf('Cancelar pedido'));
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect((await readOrder(paid.id)).status).toBe('paid');

  // Mesmo com o campo de motivo, Enter dentro dele não cancela.
  dialog = await openDialog(page, 'Cancelar este pedido', 'Cancelar este pedido?');
  await dialog.getByRole('textbox').fill('teste');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1_000);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Não cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await readOrder(paid.id)).status).toBe('paid');

  // Confirmar entrega: pergunta antes; "Ainda não" deixa a caminho.
  await page.goto(`/painel/pedidos/${shipped.id}`);
  dialog = await openDialog(page, 'Confirmar entrega ao cliente', 'O cliente já recebeu o pacote?');
  await dialog.getByRole('button', { name: 'Ainda não' }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect((await readOrder(shipped.id)).status).toBe('shipped');
  dialog = await openDialog(page, 'Confirmar entrega ao cliente', 'O cliente já recebeu o pacote?');
  await dialog.getByRole('button', { name: 'Sim, foi entregue' }).click();
  await expect.poll(async () => (await readOrder(shipped.id)).status).toBe('delivered');

  // Retirada na loja: "Cliente retirou" também pergunta.
  await page.goto(`/painel/pedidos/${pickup.id}`);
  dialog = await openDialog(page, 'Cliente retirou', 'O cliente já levou o pedido?');
  await dialog.getByRole('button', { name: 'Ainda não' }).click();
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(1_500);
  expect((await readOrder(pickup.id)).status).toBe('preparing');

  // Sair sem salvar: foco no "Continuar editando".
  await page.goto('/painel/produtos');
  await page.getByRole('link', { name: 'Editar', exact: true }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/painel\/produtos\/[^/]+$/);
  const price = page.getByLabel(/Preço/).first();
  await price.click();
  await page.keyboard.type('5');
  await page.goBack();
  dialog = page.getByRole('dialog', { name: 'Sair sem salvar?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continuar editando' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/painel\/produtos\/[^/]+$/);

  await Promise.all([paid, shipped, pickup].map(r => r.delete()));
});
