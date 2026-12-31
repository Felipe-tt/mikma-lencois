import { test, expect } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: filtra por tamanho, marca os produtos e muda o preço de todos de uma vez', async ({ page }) => {
  // Contas da equipe são revezadas: a passkey de outro teste não está neste navegador.
  await staffLogin(page, 'equipe3@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/produtos');
  await page.getByRole('group', { name: 'Filtrar por tamanho' }).getByRole('button', { name: 'Solteiro' }).click();
  await expect(page.getByText('Lençol Solteiro Malha Teste A')).toBeVisible();
  await expect(page.getByText('Lençol Casal Malha Branco')).toBeHidden();

  await page.getByLabel(/Selecionar os filtrados \(2\)/).check();
  await expect(page.getByText('2 selecionados')).toBeVisible();
  await page.getByRole('button', { name: 'Alterar selecionados' }).click();

  const dialog = page.getByRole('dialog');
  await dialog.getByText('Preço novo', { exact: true }).click();
  await dialog.getByPlaceholder('129,90').fill('120,00');
  await expect(dialog.getByText('R$ 120,00').first()).toBeVisible(); // prévia antes de gravar
  await dialog.getByRole('button', { name: 'Aplicar em 2 produtos' }).click();

  await expect(page.getByRole('status').filter({ hasText: '2 produtos alterados.' })).toBeVisible();
  // Preço do site sai do da loja pela regra das Configurações (no e2e, com a taxa do PIX).
  await expect(page.getByText(/R\$\s120,\d\d/)).toHaveCount(4); // desktop e celular, nas duas linhas
  // Preço da loja física: no interno (só a equipe lê), não no produto público.
  const [product, internal] = await Promise.all([
    db().doc('products/m1').get(),
    db().doc('products/m1/interno/loja').get(),
  ]);
  expect(product.get('storePrice')).toBeUndefined();
  expect(internal.get('storePrice')).toBe(12000);
});

test('painel: baixar o preço de todos e repetir quando a resposta se perde não baixa duas vezes', async ({ page }) => {
  await staffLogin(page, 'equipe3@e2e.mikma', 'senha-e2e-123');
  const internal = db().doc('products/m1/interno/loja');
  await internal.set({ storePrice: 10_000 }, { merge: true });
  await page.goto('/painel/produtos');
  await page.getByLabel('Selecionar Lençol Solteiro Malha Teste A').check();
  await page.getByRole('button', { name: 'Alterar selecionados' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Baixar', exact: true }).click();
  await dialog.getByLabel('Porcentagem (%)').fill('10');
  await expect(dialog.getByText('R$ 90,00').first()).toBeVisible();

  await page.route('**/api/painel/produtos/massa', async route => {
    await route.fetch();
    await route.abort();
  });
  const apply = dialog.getByRole('button', { name: 'Aplicar em 1 produto' });
  await apply.click();
  await expect(dialog.getByRole('alert')).toContainText('Erro de conexão');
  await page.unroute('**/api/painel/produtos/massa');
  await apply.click();
  await expect(dialog.getByRole('alert')).toContainText('Os preços já mudaram');
  expect((await internal.get()).get('storePrice')).toBe(9_000);
});

test('painel: voltar da edição de um produto mantém a lista onde estava', async ({ page }) => {
  // Tela baixa: com os produtos do teste a lista já rola.
  await page.setViewportSize({ width: 1280, height: 420 });
  await staffLogin(page, 'equipe2@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/produtos');
  await expect(page.getByRole('link', { name: 'Editar' })).not.toHaveCount(0);
  await page.waitForTimeout(500); // lista completa (vem do banco em tempo real)
  const last = page.getByRole('link', { name: 'Editar' }).last();
  await last.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(100);
  await last.click();
  await page.waitForURL(/\/painel\/produtos\/[^/]+$/);
  await page.getByRole('button', { name: 'Cancelar' }).first().click();
  await page.waitForURL(/\/painel\/produtos$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 5);
});

test('painel: voltar do celular na edição com mudança pergunta antes de sair', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await staffLogin(page, 'equipe2@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/produtos');
  await page.getByRole('link', { name: 'Editar', exact: true }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/painel\/produtos\/[^/]+$/);
  const editUrl = page.url();
  // O rótulo continua achando o campo com o id gerado por tela.
  const price = page.getByLabel(/Preço/).first();
  await price.click();
  await page.keyboard.type('5');
  const typed = await price.inputValue();

  // Botão voltar do navegador (o do celular faz o mesmo).
  await page.goBack();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Sair sem salvar?')).toBeVisible();
  expect(page.url()).toBe(editUrl);
  await dialog.getByRole('button', { name: 'Continuar editando' }).click();
  await expect(price).toHaveValue(typed);

  await page.goBack();
  await page.getByRole('dialog').getByRole('button', { name: 'Sair sem salvar' }).click();
  await page.waitForURL(/\/painel\/produtos$/);

  // Reabrir a edição: o Next guarda a tela anterior escondida, e os ids
  // dos campos não podem se repetir (o rótulo iria para o campo velho).
  await page.getByRole('link', { name: 'Editar', exact: true }).filter({ visible: true }).nth(1).click();
  await page.waitForURL(/\/painel\/produtos\/[^/]+$/);
  await expect(page.getByLabel(/Preço/).first()).toBeVisible();
  const dupes = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(dupes).toEqual([]);
});
