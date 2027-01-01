import { expect, test } from '@playwright/test';

import { db } from './db';
import { login, prepare } from './helpers';

/** Loja no celular e no tablet: menu, login por cima da página e botões de compra à vista. */
test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('celular: trocar de categoria pelo menu fecha o menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/produtos');
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await menu.getByRole('link', { name: 'Fronhas', exact: true }).click();
  await expect(page).toHaveURL(/categoria=Fronhas/);
  await expect(menu).toBeHidden();
});

test('celular: voltar com o login aberto fecha o login', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/produtos');
  await page.locator('a[href="/produtos/p4"]').first().click();
  await page.waitForURL(/\/produtos\/p4$/);
  await page.getByRole('button', { name: 'Adicionar aos favoritos' }).first().click();
  const modal = page.getByRole('dialog', { name: 'Entrar na sua conta' });
  await expect(modal).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/produtos$/);
  await expect(modal).toHaveCount(0);
});

test('tablet deitado e notebook: rolando o produto, os botões de compra aparecem e ficam', async ({ page }) => {
  for (const size of [
    { width: 1024, height: 700 },
    { width: 1366, height: 650 },
  ]) {
    await page.setViewportSize(size);
    // Jogo de cama: a coluna de compra mais alta.
    await page.goto('/produtos/p3');
    const add = page
      .getByRole('button', { name: /^Adicionar ao carrinho/ })
      .filter({ visible: true })
      .first();
    await expect(add).toBeVisible();
    await expect(async () => {
      await page.mouse.wheel(0, 200);
      await expect(add).toBeInViewport({ ratio: 1, timeout: 500 });
    }).toPass({ timeout: 20_000 });
  }
});

test('cartão removido com a resposta perdida: some da lista, sem erro', async ({ page }) => {
  await login(page, 'devolve@e2e.mikma', 'senha-e2e-123');
  const card = {
    id: 'c1',
    brand: 'visa',
    lastFour: '4242',
    label: '',
    isDefault: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  let cards = [card];
  await page.route('**/api/user/cards', route => route.fulfill({ json: { cards } }));
  await page.route('**/api/user/cards/c1', route => {
    // Apelido: recusa. Remover: vale, mas a resposta não chega.
    if (route.request().method() !== 'DELETE') return route.fulfill({ status: 500, json: {} });
    cards = [];
    return route.abort();
  });
  await page.goto('/conta/cartoes');
  await page.getByRole('button', { name: 'Dar um apelido' }).click();
  await page.getByPlaceholder('Ex.: Cartão pessoal').fill('Mercado');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Tente de novo' })).toBeVisible();
  await expect(page.getByPlaceholder('Ex.: Cartão pessoal')).toHaveValue('Mercado');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();

  await page.getByRole('button', { name: 'Remover', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(page.getByText('Cartão removido.')).toBeVisible();
  await expect(page.getByText('Nenhum cartão salvo')).toBeVisible();
});

test('senha nova salva com a resposta perdida: entra, em vez de dizer que o link expirou', async ({ page }) => {
  let sends = 0;
  await page.route('**/api/auth/reset-password**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { ok: true } });
    sends++;
    if (sends === 1) return route.abort();
    return route.fulfill({ status: 400, json: { error: 'Link expirado. Solicite um novo.' } });
  });
  await page.goto('/redefinir-senha?email=devolve%40e2e.mikma&token=t');
  await page.locator('#nova-senha').fill('senha-e2e-123');
  const save = page.locator('form button[type=submit]');
  await save.click();
  await expect(page.locator('.aut-recado-erro')).toBeVisible();
  await save.click();
  await expect(page.getByRole('heading', { name: 'Senha nova salva.' })).toBeVisible({ timeout: 15_000 });
});

test('celular: capa nítida, e o produto baixa só as fotos perto da que está na tela', async ({ page }) => {
  const ref = db().collection('products').doc('galeria');
  const names = ['Bege', 'Azul'];
  await ref.set({
    name: 'Lençol Casal Malha Galeria',
    category: 'Lençóis',
    price: 15990,
    tags: [],
    active: true,
    weightKg: 1,
    description: 'Produto de teste da galeria.',
    images: ['/hero-mikma.jpg', '/og-mikma.jpg', '/sobre-bg.jpg'],
    variants: names.map((colorName, i) => ({
      id: `v${i + 1}`,
      size: 'casal',
      fabric: 'Malha',
      color: '#ccc',
      colorName,
    })),
    createdAt: new Date(Date.now() - 90 * 86_400_000).toISOString(),
    updatedAt: new Date().toISOString(),
  });
  for (const id of ['v1', 'v2']) {
    await db()
      .collection('inventory')
      .doc(`galeria_${id}`)
      .set({ sku: `galeria_${id}`, productId: 'galeria', variant: { id }, quantity: 9, reserved: 0 });
  }
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const hero = page.getByRole('img', { name: /Quarto com cama arrumada/ });
    await expect(hero).toHaveJSProperty('complete', true);
    expect(await hero.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain('hero-mikma-celular');

    const photos: string[] = [];
    page.on('request', r => {
      if (r.resourceType() !== 'image') return;
      const u = new URL(r.url());
      if (u.searchParams.get('url')?.startsWith('/logo')) return;
      const big = u.pathname === '/_next/image' && Number(u.searchParams.get('w')) >= 375;
      if (big) photos.push(u.searchParams.get('url')!);
      else if (u.pathname.endsWith('.jpg')) photos.push(`original ${u.pathname}`);
    });
    // Link do e-mail "Voltou ao estoque": abre na cor pedida, não na primeira.
    await page.goto('/produtos/galeria?opcao=v2');
    await expect(page.getByRole('button', { name: 'Azul' }).first()).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => photos).toContain('/og-mikma.jpg');
    await page.waitForTimeout(1_500);
    expect([...new Set(photos)].sort()).toEqual(['/hero-mikma.jpg', '/og-mikma.jpg']);

    // Andar na galeria prepara a seguinte; ampliar abre na foto certa.
    await page.getByRole('button', { name: 'Próxima foto' }).click();
    await expect.poll(() => photos).toContain('/sobre-bg.jpg');
    await page.getByRole('button', { name: 'Ampliar foto 2 de 3' }).click();
    await expect(page.locator('.pswp').getByText('2 de 3')).toBeVisible();
    const size = await page.locator('.pswp__item[aria-hidden=false] img.pswp__img').last().boundingBox();
    expect(size!.width / size!.height).toBeCloseTo(1200 / 630, 1);
  } finally {
    await ref.delete();
    for (const id of ['v1', 'v2']) await db().collection('inventory').doc(`galeria_${id}`).delete();
  }
});
