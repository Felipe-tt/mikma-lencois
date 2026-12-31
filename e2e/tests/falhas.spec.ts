import { test, expect } from '@playwright/test';

import { cartOf, db, emptyCart } from './db';
import { addToCart, goToPayment, login, prepare } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('sem internet, o link não troca a loja pela tela do navegador e o produto avisa', async ({ page, context }) => {
  await page.goto('/produtos/p1');
  const add = page.getByRole('button', { name: /^Adicionar ao carrinho$/ }).first();
  await expect(add).toBeEnabled();

  await context.setOffline(true);
  await expect(page.getByText('Sem internet.', { exact: true })).toBeVisible();

  // Adicionar: o aviso aparece ali mesmo (na barra de compra do celular) e
  // a página continua.
  await add.click();
  await expect(
    page.getByText('Sem internet no momento. Toque de novo quando a conexão voltar.').filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Link para outra página: fica onde está, com o aviso.
  await page.locator('a[href="/carrinho"]').first().click();
  await expect(page).toHaveURL(/\/produtos\/p1/);
  await expect(page.getByText('Abra de novo quando a conexão voltar.')).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Conectado de novo')).toBeVisible();
  await add.click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();
});

test('checkout: frete e PIX fora do ar e internet caindo, sem perder nada', async ({ page, context }) => {
  test.setTimeout(150_000);
  await emptyCart('falhas@e2e.mikma');
  await login(page, 'falhas@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p2');

  // Frete fora do ar: texto simples e "Tentar de novo" que funciona sem recarregar.
  await page.route('**/api/shipping/quote', r =>
    r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Erro ao calcular frete"}' }),
  );
  await page.goto('/checkout');
  const shipAlert = page.getByRole('alert').filter({ hasText: 'Não conseguimos calcular o frete agora.' });
  await expect(shipAlert).toBeVisible({ timeout: 30_000 });
  await page.unroute('**/api/shipping/quote');
  await shipAlert.getByRole('button', { name: 'Tentar de novo' }).click();
  const pay = await goToPayment(page);

  // Sem internet ao pagar: avisa na hora, sem botão girando sem fim.
  await context.setOffline(true);
  await pay.click();
  await expect(page.getByText(/Sem internet no momento\. Seus dados continuam aqui/)).toBeVisible();
  await expect(pay).toBeEnabled();
  await context.setOffline(false);

  // Servidor do PIX fora: mensagem sem termo técnico, nem o nome do meio de pagamento.
  await page.route('**/api/payment/create-pix', r =>
    r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"AbacatePay indisponível"}' }),
  );
  await pay.click();
  const payAlert = page
    .getByRole('alert')
    .filter({ hasText: /Não conseguimos (gerar o PIX|concluir o pagamento) agora/ });
  await expect(payAlert).toBeVisible();
  await expect(page.getByText(/abacate/i)).toHaveCount(0);

  // Voltou: o mesmo botão gera o PIX, com os dados que já estavam ali.
  await page.unroute('**/api/payment/create-pix');
  await pay.click();
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
});

test('gravação que entrou mas a resposta se perdeu: um toque em Adicionar põe uma peça só', async ({ page }) => {
  const email = 'falhas@e2e.mikma';
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await page.goto('/produtos/p1');
  // A gravação do carrinho chega ao banco, mas a resposta cai no caminho
  // (internet do celular): o Firestore repete a transação sozinho.
  let lost = 0;
  await page.route(/documents:commit/, async route => {
    const response = await route.fetch();
    if (lost++ === 0) return route.abort('connectionreset');
    return route.fulfill({ response });
  });
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado/i).first()).toBeVisible();
  expect(lost, 'a resposta da primeira gravação se perdeu').toBeGreaterThan(0);
  expect((await cartOf(email)).map(i => i.quantity)).toEqual([1]);

  // O + do carrinho, do mesmo jeito: um toque, uma peça a mais. A segunda
  // gravação é a repetição da transação; depois dela o número fica.
  await page.goto('/carrinho');
  const more = page.getByRole('button', { name: /^Aumentar quantidade de / }).first();
  await expect(more).toBeEnabled();
  lost = 0;
  await more.click();
  await expect.poll(() => lost, { message: 'gravação do + e a repetição dela' }).toBeGreaterThanOrEqual(2);
  expect((await cartOf(email)).map(i => i.quantity)).toEqual([2]);
});

test('favoritos sem internet: diz que estão guardados e carrega ao tentar de novo', async ({ page }) => {
  const client = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const wishlist = db().collection('wishlists').doc(client.id);
  const before = (await wishlist.get()).data();
  await wishlist.set({ productIds: ['p1'], updatedAt: new Date().toISOString() });
  try {
    await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
    await page.route('**/api/products', route => route.abort());
    await page.goto('/favoritos');
    await expect(page.getByText('Seus favoritos continuam guardados.')).toBeVisible();
    await expect(page.getByText('Nenhum favorito ainda')).toHaveCount(0);

    await page.unroute('**/api/products');
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByRole('main').getByText('Lençol Casal Malha Branco').first()).toBeVisible();
  } finally {
    await (before ? wishlist.set(before) : wishlist.delete());
  }
});
