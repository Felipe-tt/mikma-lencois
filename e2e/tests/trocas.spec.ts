import { test, expect } from '@playwright/test';

import { db, forgetPasskeys, stockOf } from './db';
import { login, prepare, staffLogin } from './helpers';

/**
 * Concluir a troca repõe o estoque (e, com peça nova, libera o envio dela):
 * só depois que a equipe aprova. Troca só pedida ou recusada não se conclui.
 */
const STAFF = 'equipe7@e2e.mikma';
const item = {
  productId: 'p2',
  productName: 'Lençol Queen Malha Areia',
  sku: 'p2_v1',
  variant: { id: 'v1', size: 'queen', fabric: 'Malha', colorName: 'Areia' },
  quantity: 1,
  unitPrice: 25990,
};

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

async function requestedReturn() {
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const now = new Date().toISOString();
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 28180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: now },
      payment: { method: 'pix', txId: 'pix_char_troca', paidAt: now },
      createdAt: now,
      timeline: [],
    });
  const retRef = await db()
    .collection('returns')
    .add({
      orderId: orderRef.id,
      userId: user.id,
      customerName: 'Gabriela Torres',
      type: 'troca',
      reason: 'Ficou folgado',
      items: [item],
      devolverPor: 'loja',
      status: 'solicitada',
      restocked: false,
      createdAt: now,
      createdBy: 'cliente',
    });
  return { orderRef, retRef };
}

test('equipe conclui a troca só depois de aprovar, e o estoque volta uma vez', async ({ page }) => {
  test.setTimeout(150_000);
  const requested = await requestedReturn();
  const rejected = await requestedReturn();
  await rejected.retRef.update({ status: 'recusada', motivoRecusa: 'Peças lavadas ou com sinais de uso.' });
  const before = await stockOf('p2_v1');

  await forgetPasskeys(STAFF);
  await staffLogin(page, STAFF, 'senha-e2e-123');
  await page.goto('/painel/trocas');
  const cardOf = (id: string) =>
    page.locator('div.border', { hasText: `Pedido #${id.slice(-8).toUpperCase()}` }).first();
  const complete = /Concluir e repor estoque|Concluir sem repor/;

  // Recusada: nada para concluir.
  await expect(cardOf(rejected.orderRef.id).getByText(/Motivo da recusa:/)).toBeVisible();
  await expect(cardOf(rejected.orderRef.id).getByRole('button', { name: complete })).toHaveCount(0);

  // Só pedida: aprovar ou recusar, concluir ainda não.
  const card = cardOf(requested.orderRef.id);
  await expect(card.getByRole('button', { name: 'Aprovar' })).toBeVisible();
  await expect(card.getByRole('button', { name: complete })).toHaveCount(0);

  // Aprovada: aí sim conclui, e o estoque volta uma vez só.
  await card.getByRole('button', { name: 'Aprovar' }).click();
  await expect.poll(async () => (await requested.retRef.get()).get('status')).toBe('aprovada');
  const restock = card.getByRole('button', { name: 'Concluir e repor estoque' });
  await expect(restock).toBeVisible();
  await restock.click();
  await expect.poll(async () => (await requested.retRef.get()).get('status')).toBe('concluida');
  expect((await requested.retRef.get()).get('restocked')).toBe(true);
  expect(await stockOf('p2_v1')).toBe(before + 1);
  await expect(card.getByRole('button', { name: complete })).toHaveCount(0);

  // A recusada segue como estava.
  expect((await rejected.retRef.get()).get('status')).toBe('recusada');
});

test('pedido sem troca: a página da troca diz que não há, mesmo com o vazio já no cache', async ({ page }) => {
  test.setTimeout(120_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const now = new Date().toISOString();
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 28180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: now },
      payment: { method: 'pix', txId: 'pix_sem_troca', paidAt: now },
      createdAt: now,
      timeline: [],
    });
  await login(page, 'devolve@e2e.mikma', 'senha-e2e-123');
  // A página do pedido deixa a consulta das trocas (vazia) no cache do aparelho.
  await page.goto(`/pedidos/${orderRef.id}`);
  await expect(page.getByRole('button', { name: /Pedir troca ou devolução/ })).toBeVisible();
  // Link antigo ou endereço digitado: antes ficava no esqueleto para sempre.
  await page.goto(`/pedidos/${orderRef.id}/troca`);
  await expect(page.getByText('Nenhuma troca neste pedido')).toBeVisible({ timeout: 15_000 });
});

test('pedido apagado: a equipe vê que não existe, mesmo com o vazio já no cache', async ({ page }) => {
  test.setTimeout(120_000);
  const orderRef = db().collection('orders').doc();
  await forgetPasskeys(STAFF);
  await staffLogin(page, STAFF, 'senha-e2e-123');
  // Primeira visita: o servidor diz que não existe e o vazio fica no cache.
  await page.goto(`/pedidos/${orderRef.id}`);
  await expect(page.getByText('Pedido não encontrado')).toBeVisible({ timeout: 15_000 });
  // Link antigo aberto de novo: antes ficava no esqueleto para sempre.
  await page.reload();
  await expect(page.getByText('Pedido não encontrado')).toBeVisible({ timeout: 15_000 });
});
