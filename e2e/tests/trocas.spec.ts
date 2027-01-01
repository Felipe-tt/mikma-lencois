import { test, expect } from '@playwright/test';

import { db, stockOf } from './db';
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
  await page.getByRole('button', { name: 'Sim, concluir' }).click();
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
  await staffLogin(page, STAFF, 'senha-e2e-123');
  // Primeira visita: o servidor diz que não existe e o vazio fica no cache.
  await page.goto(`/pedidos/${orderRef.id}`);
  await expect(page.getByText('Pedido não encontrado')).toBeVisible({ timeout: 15_000 });
  // Link antigo aberto de novo: antes ficava no esqueleto para sempre.
  await page.reload();
  await expect(page.getByText('Pedido não encontrado')).toBeVisible({ timeout: 15_000 });
});

test('código dos Correios vencido: o cliente pede outro e a equipe vê que venceu', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const { orderRef, retRef } = await requestedReturn();
  await retRef.update({
    status: 'aprovada',
    devolverPor: 'correios',
    reversa: { id: 'pp_venc', codigoObjeto: 'QB123456789BR', validade: '2026-01-05' },
  });
  await login(page, 'devolve@e2e.mikma', 'senha-e2e-123');
  await page.goto(`/pedidos/${orderRef.id}/troca`);
  await expect(page.getByRole('heading', { name: 'O prazo do código acabou' })).toBeVisible();
  await expect(page.getByText('QB123456789BR')).toHaveCount(0);

  const staffContext = await browser.newContext();
  await prepare(staffContext);
  const staffPage = await staffContext.newPage();
  await staffLogin(staffPage, STAFF, 'senha-e2e-123');
  await staffPage.goto('/painel/trocas');
  await expect(staffPage.getByText(/Este código venceu em 05\/01/)).toBeVisible();
  await staffContext.close();
});

test('devolver a peça que veio de uma troca: o valor inclui o pago no pedido anterior', async ({ page }) => {
  test.setTimeout(150_000);
  const { orderRef, retRef } = await requestedReturn();
  // Só o frete foi cobrado neste pedido; a peça foi paga no anterior.
  await orderRef.update({ totalCents: 2190, troca: { origemOrderId: 'antigo', creditoPagoCents: 25990 } });
  await retRef.update({ type: 'devolucao', status: 'concluida' });
  await staffLogin(page, STAFF, 'senha-e2e-123');
  await page.goto('/painel/trocas');
  const card = page.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await expect(card.getByRole('button', { name: /Devolver R\$\s281,80/ })).toBeVisible();
});

test('compra devolvida em duas vezes: a segunda devolve o frete junto', async ({ page }) => {
  test.setTimeout(150_000);
  const { orderRef, retRef } = await requestedReturn();
  const other = { ...item, sku: 'p2_v9', unitPrice: 10000 };
  await orderRef.update({ items: [item, other], totalCents: 38180 });
  await retRef.update({ type: 'devolucao', status: 'concluida', estorno: { status: 'feito', cents: 25990 } });
  await db()
    .collection('returns')
    .add({ ...(await retRef.get()).data(), items: [other], estorno: null });
  await staffLogin(page, STAFF, 'senha-e2e-123');
  await page.goto('/painel/trocas');
  await expect(page.getByRole('button', { name: /Devolver R\$\s121,90/ })).toBeVisible();
});

test('devolução concluída com o estorno recusado: a tela diz que o dinheiro não voltou', async ({ page }) => {
  test.setTimeout(120_000);
  const { orderRef, retRef } = await requestedReturn();
  await retRef.update({ type: 'devolucao', status: 'aprovada' });
  await staffLogin(page, STAFF, 'senha-e2e-123');
  await page.route('**/estorno', route =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 409, json: { error: 'O cliente não tem CPF no cadastro.' } })
      : route.fallback(),
  );
  await page.goto('/painel/trocas');
  const card = page.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await card.getByRole('button', { name: 'Concluir e repor estoque' }).click();
  await page.getByRole('button', { name: 'Concluir e devolver o dinheiro' }).click();
  // Antes: "Concluído e devolvido ao estoque.", como se tivesse pago.
  await expect(page.getByText(/o dinheiro ainda não voltou: O cliente não tem CPF/)).toBeVisible();
  await expect(card.getByText('Dinheiro a devolver')).toBeVisible();
});

test('aprovada e as peças não vêm: a equipe encerra sem mexer no estoque nem no dinheiro', async ({ page }) => {
  test.setTimeout(120_000);
  const { orderRef, retRef } = await requestedReturn();
  // Peça nova sem diferença a pagar: o pedido dela já nasce pago.
  const swapRef = await db()
    .collection('orders')
    .add({
      ...(await orderRef.get()).data()!,
      status: 'paid',
      items: [{ ...item, productId: 'p3', sku: 'p3_v1' }],
      totalCents: 0,
      troca: { returnId: retRef.id, origemOrderId: orderRef.id, aguardandoPecas: true, creditoPagoCents: 25990 },
    });
  await retRef.update({ status: 'aprovada', saldoCents: 0, reenvioOrderId: swapRef.id });
  const before = await stockOf('p2_v1');
  await staffLogin(page, STAFF, 'senha-e2e-123');
  await page.goto('/painel/trocas');
  const card = page.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await card.getByRole('button', { name: 'As peças não vão voltar' }).click();
  await page.getByPlaceholder('Motivo, o cliente vai ver (opcional)').fill('O cliente resolveu ficar com a peça.');
  await page.getByRole('button', { name: 'Encerrar troca' }).click();
  await expect.poll(async () => (await retRef.get()).get('status')).toBe('recusada');
  await expect(card.getByText('Encerrada', { exact: true })).toBeVisible();
  const saved = (await retRef.get()).data()!;
  expect(saved.motivoRecusa).toBe('O cliente resolveu ficar com a peça.');
  expect(saved.restocked).toBe(false);
  expect(saved.estorno).toBeUndefined();
  expect(await stockOf('p2_v1')).toBe(before);
  const swap = (await swapRef.get()).data()!;
  expect(swap.status).toBe('cancelled');
  expect(swap.payment.refundStatus).toBeUndefined();
  // E o pedido dela não manda devolver dinheiro de peça que ficou com o cliente.
  await page.goto(`/painel/pedidos/${swapRef.id}`);
  await expect(page.getByText(/Este pedido foi cancelado/)).toBeVisible();
  await expect(page.getByText(/O cliente também pagou|^Devolva/)).toHaveCount(0);
});
