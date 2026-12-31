import { test, expect } from '@playwright/test';

import { cartOf, emptyCart } from './db';
import { addToCart, login, prepare } from './helpers';

const USER = 'falhas@e2e.mikma';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('catálogo: dois filtros tocados em seguida valem os dois', async ({ page }) => {
  // A lista nova demora: o segundo toque cai antes de ela chegar.
  await page.route('**/produtos?**', async route => {
    if (route.request().headers()['rsc']) await new Promise(r => setTimeout(r, 1_500));
    await route.continue();
  });
  await page.goto('/produtos');
  const size = page.getByRole('navigation', { name: 'Tamanho' });
  const color = page.getByRole('navigation', { name: 'Cor' });
  await size.getByRole('link', { name: /^Queen/ }).click();
  await color.getByRole('link', { name: 'Areia' }).click();
  await expect(page).toHaveURL(/tamanho=queen&cor=areia$/);
  await expect(size.getByRole('link', { name: /^Queen/ })).toHaveAttribute('aria-current', 'page');

  await color.getByRole('link', { name: 'Areia' }).click();
  await size.getByRole('link', { name: /^Todos/ }).click();
  await expect(page).toHaveURL(/\/produtos$/);
  await color.getByRole('link', { name: 'Areia' }).click();
  await color.getByRole('link', { name: 'Branco' }).click();
  await expect(page).toHaveURL(/cor=(areia,branco|branco,areia)$/);
});

test('produto: voltar do "Comprar agora" mantém a fronha e não leva dois jogos', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, USER, 'senha-e2e-123');
  await emptyCart(USER);
  await page.goto('/produtos/p3');
  await page.getByRole('button', { name: 'Trocar a estampa', exact: true }).click();
  await page.getByRole('dialog').getByRole('radio', { name: 'Azul' }).click();
  await expect(page.getByRole('button', { name: /^Trocar a estampa \(.*Azul/ })).toBeVisible();
  const buy = page.getByRole('button', { name: 'Comprar agora' }).first();
  await buy.click();
  await page.waitForURL('**/checkout');
  await expect.poll(async () => (await cartOf(USER)).length).toBe(1);

  await page.goto('/produtos/p3');
  await expect(page.getByRole('button', { name: /^Trocar a estampa \(.*Azul/ })).toBeVisible();
  await buy.click();
  await page.waitForURL('**/checkout');
  const cart = await cartOf(USER);
  expect(cart.map(i => i.quantity)).toEqual([1]);

  // Tablet em pé: o nome da fronha tem largura no carrinho.
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/carrinho');
  const name = page.getByRole('main').getByText('Azul', { exact: true }).filter({ visible: true }).first();
  await expect(name).toBeVisible();
  expect((await name.boundingBox())!.width).toBeGreaterThan(20);
  await emptyCart(USER);
});

test('produto: corrigir o CEP durante o cálculo mostra o frete do CEP novo', async ({ page }) => {
  await page.route('**/shipping-estimate', async route => {
    const { destCep } = route.request().postDataJSON();
    if (destCep === '01310100') await new Promise(r => setTimeout(r, 1_500));
    const options = [{ carrier: 'x', label: `Entrega ${destCep}`, priceCents: 1000, estimatedDays: 3 }];
    await route.fulfill({ json: { options } }).catch(() => {});
  });
  await page.goto('/produtos/p1');
  const cep = page.getByRole('textbox', { name: 'CEP para calcular o frete' });
  await cep.fill('01310100');
  await cep.fill('0131020');
  await cep.fill('01310200');
  await expect(page.getByText('Entrega 01310200')).toBeVisible();
  await page.waitForTimeout(1_600);
  await expect(page.getByText('Entrega 01310100')).toHaveCount(0);
  await cep.fill('0131');
  await expect(page.getByText('Entrega 01310200')).toHaveCount(0);
});

test('catálogo: com a barra do frete grátis as abas param abaixo do cabeçalho', async ({ page }) => {
  await page.goto('/produtos');
  // A loja de teste não tem frete grátis: põe no cabeçalho uma barra igual.
  await page
    .locator('header')
    .first()
    .evaluate(h => {
      const bar = document.createElement('div');
      bar.dataset.freteGratis = '';
      bar.style.height = '28px';
      h.append(bar);
    });
  const tabs = page.getByRole('navigation', { name: 'Categoria' });
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px';
    window.scrollTo(0, 900);
  });
  await expect
    .poll(async () => {
      const header = (await page.locator('header').first().boundingBox())!;
      return Math.abs((await tabs.boundingBox())!.y - (header.y + header.height));
    })
    .toBeLessThanOrEqual(2);
});

test('carrinho: calcular o frete leva o foco ao "trocar"', async ({ page }) => {
  await login(page, 'fluxo@e2e.mikma', 'senha-e2e-123');
  await emptyCart('fluxo@e2e.mikma');
  await addToCart(page, 'p1');
  await page.goto('/carrinho');
  await page
    .getByRole('button', { name: /^(Calcular pelo CEP|trocar)$/ })
    .first()
    .click();
  await page.locator('#cart-cep').fill('01310100');
  await page.locator('#cart-cep').press('Enter');
  await expect(page.getByRole('button', { name: 'trocar', exact: true })).toBeFocused();
  await emptyCart('fluxo@e2e.mikma');
});
