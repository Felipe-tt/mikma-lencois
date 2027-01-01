import { test, expect, type Page } from '@playwright/test';

import { db, stockOf } from './db';
import { prepare, staffLogin } from './helpers';

/** Sinal ruim no painel: repetir não duplica e falha não vira "não existe". */
test.beforeEach(async ({ context }) => {
  await prepare(context);
});

/** Tira do aparelho a cópia do banco e corta a ligação com ele. */
async function withoutDatabase(page: Page) {
  await page.goto('/produtos');
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      if (name?.startsWith('firestore')) indexedDB.deleteDatabase(name);
    }
  });
  await page.route(/:8080\//, route => route.abort());
}

test('painel: a resposta das etiquetas se perde e tentar de novo não soma outra vez', async ({ page }) => {
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  const before = await stockOf('p4_v1');
  await page.goto('/painel/estoque/pecas');
  await page.getByRole('tab', { name: 'Etiquetar' }).click();
  await page.getByRole('button', { name: 'Escolher a peça' }).click();
  await page.getByLabel('Procurar pelo nome').fill('fronha avulsa malha azul');
  await page
    .getByRole('dialog', { name: 'Qual peça?' })
    .getByRole('button', { name: /Fronha/ })
    .first()
    .click();
  await page.getByLabel('Quantas etiquetas').fill('2');

  // O servidor grava, mas a resposta não chega ao celular.
  await page.route('**/api/painel/pecas/entrada', async route => {
    await route.fetch();
    await route.abort();
  });
  const generate = page.getByRole('button', { name: 'Gerar 2 etiquetas' });
  await generate.click();
  await expect(page.getByText('A internet falhou no meio.', { exact: false })).toBeVisible();
  expect(await stockOf('p4_v1')).toBe((before ?? 0) + 2);
  await page.unroute('**/api/painel/pecas/entrada');
  await generate.click();
  await expect(page.getByText('2 peças entraram no estoque')).toBeVisible();
  expect(await stockOf('p4_v1')).toBe((before ?? 0) + 2);

  const pieces = await db().collection('pecas').where('sku', '==', 'p4_v1').get();
  expect(pieces.size).toBe(2);
  await Promise.all(pieces.docs.map(d => d.ref.delete()));
  await db().doc('inventory/p4_v1').update({ quantity: before });
});

test('painel: contagem de outro dia pergunta antes de continuar', async ({ page }) => {
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  await page.evaluate(() =>
    localStorage.setItem(
      'inventario-pecas',
      JSON.stringify({ escopo: '', codigos: ['AAAA1111', 'BBBB2222'], em: Date.now() - 3 * 86_400_000 }),
    ),
  );
  await page.goto('/painel/estoque/pecas');
  await page.getByRole('tab', { name: 'Conferir' }).click();
  await expect(page.getByRole('heading', { name: /Tem uma contagem de .* guardada/ })).toBeVisible();
  await page.getByRole('button', { name: 'Começar outra' }).click();
  await expect(page.getByText('etiquetas bipadas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Começar de novo' })).toHaveCount(0);
});

test('painel: pedido e trocas sem resposta do banco dizem que não carregaram', async ({ page }) => {
  test.setTimeout(120_000);
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  await withoutDatabase(page);
  await page.goto('/painel/pedidos/pedido-que-nao-abriu');
  await expect(page.getByText('Não foi possível carregar o pedido.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Pedido não encontrado')).toHaveCount(0);
  // O Início não diz "tudo em dia" sem resposta.
  await page.goto('/painel');
  await expect(page.getByText('Não foi possível carregar o resumo da loja.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Tudo em dia')).toHaveCount(0);
  await page.goto('/painel/avaliacoes');
  await expect(page.getByText('Não foi possível carregar as avaliações.')).toBeVisible({ timeout: 30_000 });
});

test('painel: rascunho de um produto que já foi salvo não cria outro igual', async ({ page }) => {
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  const total = async () => (await db().collection('products').count().get()).data().count;
  const before = await total();
  await page.goto('/painel/produtos');
  // O app fechou depois de o produto chegar ao servidor e antes de apagar o rascunho.
  await page.evaluate(() => {
    localStorage.setItem('mikma-rascunho-produto-id', 'p4');
  });
  await page.goto('/painel/produtos/novo');
  await page.getByRole('button', { name: /foto/i }).first().click();
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await page.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  const next = page.getByRole('button', { name: 'Continuar', exact: true });
  await next.click();
  await page.getByRole('button', { name: 'Lençóis' }).click();
  await page.getByRole('button', { name: 'Solteiro', exact: true }).click();
  await next.click();
  await page.getByLabel(/Nome/).first().fill('Lençol Rascunho Teste');
  await page.getByLabel(/Preço/).first().fill('89,90');
  await page.getByLabel('Nome da cor').fill('Branco');
  await next.click();
  await expect(page.getByRole('button', { name: 'Publicar na loja' })).toBeVisible();
  // O rascunho se salva sozinho pouco depois da última mudança.
  await page.waitForTimeout(3_000);

  await page.goto('/painel/produtos/novo?continuar');
  const publish = page.getByRole('button', { name: 'Publicar na loja' });
  await expect(publish).toBeVisible();
  await publish.click();
  await expect(page.getByRole('alertdialog', { name: 'Este produto já tinha sido salvo.' })).toBeVisible();
  expect(await total()).toBe(before);
});

test('configurações: apagar o número todo volta ao valor de antes, não ao último algarismo', async ({ page }) => {
  await staffLogin(page, 'admin@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/configuracoes?aba=entrega');
  const field = page.getByLabel('Valor mínimo para frete grátis (R$)');
  await field.click();
  await field.fill('199');
  await field.blur();
  await expect(field).toHaveValue('199');
  await field.click();
  await field.press('End');
  for (let i = 0; i < 3; i++) await field.press('Backspace');
  await expect(field).toHaveValue('');
  await field.blur();
  await expect(field).toHaveValue('199');
  await field.click();
  await field.fill('0');
  await expect(page.getByText('Agora: sem frete grátis.')).toBeVisible();
});

test('painel: Início sem internet mostra os pedidos guardados no aparelho', async ({ page, context }) => {
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  const id = `ord_inicio_${Date.now()}`;
  await db()
    .doc(`orders/${id}`)
    .set({
      userId: 'inicio-e2e',
      customerName: 'Cliente Guardado',
      status: 'paid',
      createdAt: new Date().toISOString(),
      items: [],
      totalCents: 1_000,
      payment: { method: 'pix', status: 'paid', paidAt: new Date() },
      delivery: { method: 'pickup' },
      timeline: [],
    });
  try {
    await page.goto('/painel');
    await expect(page.getByText('Cliente Guardado').first()).toBeVisible();
    await page.goto('/painel/produtos');
    await context.route(/:8080\//, route => route.abort());
    await page.goto('/painel');
    await expect(page.getByText('Cliente Guardado').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Não foi possível carregar o resumo da loja.')).toHaveCount(0);
  } finally {
    await db().doc(`orders/${id}`).delete();
  }
});

test('painel: "Tentar de novo" sem internet não tira a pessoa do painel', async ({ page, context }) => {
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
  await withoutDatabase(page);
  await page.goto('/painel/cupons');
  const retry = page.getByRole('button', { name: 'Tentar de novo' });
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await context.setOffline(true);
  await retry.click();
  await expect(page.getByText('Ainda sem internet.', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/painel\/cupons$/);
  await context.setOffline(false);
  await page.unroute(/:8080\//);
  // A lista às vezes volta sozinha antes do toque: o botão some, e tudo bem.
  await expect(async () => {
    if (await retry.isVisible()) await retry.click({ timeout: 2_000 });
    await expect(page.locator('main .skeleton')).toHaveCount(0, { timeout: 5_000 });
    await expect(retry).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByRole('button', { name: 'Criar cupom' }).first()).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
});
