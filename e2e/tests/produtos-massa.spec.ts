import { test, expect } from '@playwright/test';

import { db, forgetPasskeys } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: filtra por tamanho, marca os produtos e muda o preço de todos de uma vez', async ({ page }) => {
  // Contas da equipe são revezadas: a passkey de outro teste não está neste navegador.
  await forgetPasskeys('equipe3@e2e.mikma');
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

test('painel: voltar da edição de um produto mantém a lista onde estava', async ({ page }) => {
  // Tela baixa: com os produtos do teste a lista já rola.
  await page.setViewportSize({ width: 1280, height: 420 });
  await forgetPasskeys('equipe2@e2e.mikma');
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
