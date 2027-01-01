import { test, expect } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: produto novo com foto sai publicado, no iPhone também, com o tipo escolhido', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  // O Safari não gera WebP: pede WebP e recebe PNG, que as regras recusam.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
      original.call(this, done, type === 'image/webp' ? 'image/png' : type, quality);
    };
  });
  await staffLogin(page, 'equipe5@e2e.mikma', 'senha-e2e-123');
  const staff = await db().collection('users').where('email', '==', 'equipe5@e2e.mikma').limit(1).get();
  // O último tipo cadastrado vem pronto, mas não troca a escolha já feita.
  await staff.docs[0].ref.set(
    { 'staffPrefs.lastCategory': 'Fronhas', 'staffPrefs.lastSize': 'queen' },
    { merge: true },
  );

  await page.goto('/painel/produtos/novo');
  await page.getByRole('button', { name: /foto/i }).first().click();
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: await page.screenshot() });
  await page.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  const next = page.getByRole('button', { name: 'Continuar', exact: true });
  await next.click();
  await expect(page.getByRole('button', { name: 'Fronhas' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Lençóis' }).click();
  await page.getByRole('button', { name: 'Solteiro', exact: true }).click();

  // Vai ver os pedidos e volta: a escolha continua.
  await page.getByRole('link', { name: 'Pedidos' }).filter({ visible: true }).last().click();
  await page.waitForURL(/\/painel\/pedidos/);
  await page.goBack();
  await page.waitForURL(/\/painel\/produtos\/novo/);
  await page.waitForTimeout(1_000);
  await expect(page.getByRole('button', { name: 'Lençóis' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Solteiro', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await next.click();
  await page.getByLabel(/Nome/).first().fill('Lençol Cadastro Teste');
  await page.getByLabel(/Preço/).first().fill('89,90');
  await page.getByLabel('Nome da cor').fill('Branco');

  // Sai pelo menu e abre por "Novo produto": continua no passo 3, o Voltar
  // da tela leva ao passo 2 e publicar mostra a confirmação.
  const openNew = async () => {
    await page.getByRole('button', { name: /^Menu/ }).click();
    await page
      .getByRole('dialog', { name: 'Menu do painel' })
      .getByRole('link', { name: /^Produtos/ })
      .click();
    await page.waitForURL(/\/painel\/produtos$/);
    await page.locator('a[href="/painel/produtos/novo"]').filter({ visible: true }).first().click();
    await page.waitForURL(/\/painel\/produtos\/novo/);
  };
  // Com o teclado aberto a barra de baixo some: fecha antes.
  await page.getByLabel('Nome da cor').blur();
  await openNew();
  await expect(page.getByLabel(/Nome/).first()).toHaveValue('Lençol Cadastro Teste');
  await page.getByRole('button', { name: 'Voltar', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByRole('button', { name: 'Lençóis' })).toBeVisible();
  await next.click();
  await next.click();
  await page.getByRole('button', { name: 'Publicar na loja' }).click();
  await expect(page.getByRole('heading', { name: 'Produto publicado!' })).toBeVisible();

  // Outro "Novo produto" começa limpo, sem a confirmação do anterior.
  await openNew();
  await expect(page.getByRole('heading', { name: 'Produto publicado!' })).toHaveCount(0);
  await expect(page.getByText('Passo 1 de', { exact: false })).toBeVisible();

  const saved = await db().collection('products').where('name', '==', 'Lençol Cadastro Teste').get();
  expect(saved.size).toBe(1);
  expect(saved.docs[0].get('images')[0]).toContain('.jpg');
  expect(saved.docs[0].get('variants')[0].size).toBe('solteiro');
  await saved.docs[0].ref.delete();
});

test('painel: reabrir a edição mostra o preço de agora, não o da tela guardada', async ({ page }) => {
  await staffLogin(page, 'equipe2@e2e.mikma', 'senha-e2e-123');
  const internal = db().doc('products/m1/interno/loja');
  const before = (await internal.get()).data();
  await page.goto('/painel/produtos');
  const edit = page.locator('a[href="/painel/produtos/m1"]').filter({ visible: true }).first();
  await edit.click();
  const price = page.getByLabel(/Preço/).filter({ visible: true }).first();
  await expect(price).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).first().click();
  await page.waitForURL(/\/painel\/produtos$/);

  await internal.set({ storePrice: 7_700 }, { merge: true });
  await edit.click();
  await page.waitForURL(/\/painel\/produtos\/m1$/);
  await expect(price).toHaveValue(/^77(,00)?$/);
  if (before) await internal.set(before);
  else await internal.delete();
});

test('painel: voltar do celular com a câmera aberta guarda as fotos e continua no cadastro', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await staffLogin(page, 'equipe5@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/produtos');
  await page.goto('/painel/produtos/novo');
  const photo = { name: 'foto.png', mimeType: 'image/png', buffer: await page.screenshot() };
  const open = page.getByRole('button', { name: /foto/i }).first();
  await open.click();
  await page.locator('input[type=file]').last().setInputFiles(photo);
  await expect(page.getByRole('button', { name: 'Concluir · 1 foto' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Foto do produto')).toHaveCount(0);
  await expect(page).toHaveURL(/\/painel\/produtos\/novo/);
  await expect(page.getByRole('button', { name: 'Remover a foto 1' })).toBeVisible();

  // Fechada pelo botão, a entrada extra sai: um voltar basta para sair do passo 2.
  await page.getByRole('button', { name: /foto/i }).last().click();
  await page.getByRole('button', { name: 'Fechar', exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Fronhas' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Remover a foto 1' })).toBeVisible();
  await page.goBack();
  await page.waitForURL(/\/painel\/produtos$/);
});
