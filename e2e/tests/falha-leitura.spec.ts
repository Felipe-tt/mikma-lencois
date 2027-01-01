import { test, expect } from '@playwright/test';

import { db } from './db';
import { login, prepare } from './helpers';

/** Leitura que falhou não é "você não tem nada": a tela diz e deixa tentar de novo. */
const USER = 'devolve@e2e.mikma';
const PASSWORD = 'senha-e2e-123';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('conta, dados e cartões: a falha oferece tentar de novo, no lugar de "nenhum"', async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, USER, PASSWORD);

  await page.route('**/api/user/cards', route => route.fulfill({ status: 500, json: { error: 'Falhou.' } }));
  await page.goto('/conta/cartoes');
  const retry = page.getByRole('button', { name: 'Tentar de novo' });
  await expect(retry).toBeVisible();
  await expect(page.getByText('Nenhum cartão salvo')).toHaveCount(0);
  await page.unroute('**/api/user/cards');
  await page.route('**/api/user/cards', route => route.fulfill({ json: { cards: [] } }));
  await retry.click();
  await expect(page.getByText('Nenhum cartão salvo')).toBeVisible();

  await page.route('**/api/user/pii', route => route.abort());
  await page.route('**/api/user/export', route => route.fulfill({ status: 500, json: { error: 'Falhou agora.' } }));
  await page.goto('/perfil');
  await expect(page.getByText('Não deu para carregar seu celular e CPF.')).toBeVisible();
  await page.unroute('**/api/user/pii');
  await retry.click();
  await expect(page.getByText('***.', { exact: false })).toBeVisible();

  // O erro sai embaixo do botão tocado.
  const download = page.getByRole('button', { name: 'Baixar meus dados' });
  await download.click();
  const error = page.getByRole('alert').filter({ hasText: 'Não foi possível exportar seus dados agora.' });
  await expect(error).toBeInViewport();

  // Remover o endereço pergunta antes.
  await page.getByRole('button', { name: 'Remover', exact: true }).click();
  await page.getByRole('button', { name: 'Manter o endereço' }).click();
  await expect(page.getByRole('button', { name: 'Editar endereço' })).toBeVisible();

  // Banco fora do ar: a cópia do aparelho vazia não vira "nenhum pedido".
  await page.goto('/produtos');
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      if (name?.startsWith('firestore')) indexedDB.deleteDatabase(name);
    }
  });
  await page.route(/:8080\//, route => route.abort());
  await page.goto('/conta');
  await expect(page.getByText('Não deu para carregar seus pedidos.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Nenhum pedido em andamento')).toHaveCount(0);

  await page.goto('/favoritos');
  await expect(page.getByText('Seus favoritos continuam guardados.', { exact: false })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('Nenhum favorito ainda')).toHaveCount(0);

  await page.goto('/carrinho');
  await expect(page.getByText('Não conseguimos abrir seu carrinho', { exact: false })).toBeVisible({ timeout: 30_000 });

  await page.goto('/produtos/p1#avaliar');
  await expect(page.getByText('Não deu para abrir a avaliação.', { exact: false })).toBeVisible({ timeout: 30_000 });

  // O banco volta: o mesmo botão resolve, sem dizer que os favoritos saíram da loja.
  await page.goto('/favoritos');
  await expect(retry).toBeVisible({ timeout: 30_000 });
  await page.unroute(/:8080\//);
  await retry.click();
  await expect(page.getByText('Nenhum favorito ainda')).toBeVisible({ timeout: 30_000 });
});

test('e-mail "Avaliar" sem login: a página pede para entrar', async ({ page }) => {
  await page.goto('/produtos/p1#avaliar');
  await page.getByRole('button', { name: 'Entrar para avaliar' }).click();
  await expect(page.getByRole('dialog').getByText('Entre para avaliar sua compra.')).toBeVisible();
  await page.goto('/produtos/p2');
  await expect(page.getByRole('heading', { name: 'Avaliações' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrar para avaliar' })).toHaveCount(0);
});

test('troca: a falha no cálculo tem "Tentar de novo"', async ({ page }) => {
  test.setTimeout(90_000);
  const user = (await db().collection('users').where('email', '==', USER).limit(1).get()).docs[0];
  const now = new Date().toISOString();
  const order = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: USER,
      items: [
        {
          productId: 'p3',
          productName: 'Jogo de Cama King Malha Cinza',
          sku: 'p3_v1',
          variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
          quantity: 1,
          unitPrice: 39990,
        },
      ],
      address: user.get('address'),
      totalCents: 42180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: now },
      payment: { method: 'pix', txId: 'pix_char_falha', paidAt: now },
      createdAt: now,
      timeline: [],
    });
  try {
    await login(page, USER, PASSWORD);
    await page.route('**/troca/cotacao', route => route.abort());
    await page.goto(`/pedidos/${order.id}`);
    await page.getByRole('button', { name: /Pedir troca ou devolução/ }).click();
    const form = page.getByRole('region', { name: 'Pedir troca ou devolução' });
    await expect(form.getByText('Sem conexão para calcular o valor.')).toBeVisible();
    await page.unroute('**/troca/cotacao');
    await form.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(form.getByText('Frete do novo envio', { exact: false })).toBeVisible({ timeout: 20_000 });
  } finally {
    await order.delete();
  }
});
