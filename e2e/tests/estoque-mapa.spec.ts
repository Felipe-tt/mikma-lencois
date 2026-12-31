import { test, expect } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: estoque por tamanho mostra as pilhas, abre a foto e lembra a tela escolhida', async ({ page }) => {
  await staffLogin(page, 'equipe5@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/estoque');

  await expect(page.getByRole('tab', { name: 'Ver estoque' })).toHaveAttribute('aria-selected', 'true');
  const sizes = page.getByRole('tablist', { name: 'Tamanho' });
  // Berço só aparece com produto de berço cadastrado (o seed não tem).
  await expect(sizes.getByRole('tab', { name: /Berço/ })).toHaveCount(0);
  await sizes.getByRole('tab', { name: /Casal/ }).click();
  const queenPanel = page.getByRole('tabpanel', { name: 'Casal' });
  await expect(queenPanel.getByRole('heading', { name: 'Casal' })).toBeVisible();

  await queenPanel.getByRole('button', { name: /^\d+ peças? Branco( Acabando)?\. Ver foto$/ }).click();
  const detail = page.getByRole('dialog', { name: 'Lençol Casal Malha Branco' });
  await expect(detail.getByText('Para vender')).toBeVisible();

  // Gerar etiqueta abre as etiquetas com a mesma peça já escolhida.
  await detail.getByRole('link', { name: 'Gerar etiqueta' }).click();
  await page.waitForURL(/\/painel\/estoque\/pecas\?etiquetar=/);
  await expect(page.getByRole('tab', { name: 'Etiquetar' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Trocar de peça' })).toBeVisible();
  await expect(page.getByText('Lençol Casal Malha Branco').first()).toBeVisible();
  await expect(page.getByRole('radio', { name: /Não, já estavam na loja/ })).toBeChecked();
  await page.goto('/painel/estoque');
  await sizes.getByRole('tab', { name: /Casal/ }).click();
  await queenPanel.getByRole('button', { name: /^\d+ peças? Branco( Acabando)?\. Ver foto$/ }).click();
  await detail.getByRole('button', { name: 'Vender / Chegou' }).click();
  await expect(page.getByRole('tab', { name: 'Vender / Chegou' })).toHaveAttribute('aria-selected', 'true');

  // A tela de vender continua escolhida ao voltar para o estoque.
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Vender / Chegou' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Ver estoque' }).click();
  await expect(page.getByRole('tablist', { name: 'Tamanho' })).toBeVisible();

  // Lista de produtos mostra quantas peças tem para vender.
  await page.goto('/painel/produtos');
  await expect(page.getByText(/em estoque|Esgotado/).first()).toBeVisible();
});

test('painel: a peça que acabou mostra quantos clientes pediram para avisar', async ({ page }) => {
  // Produto escondido da loja e só deste teste: não mexe no estoque dos outros.
  const refs = {
    product: db().collection('products').doc('espera1'),
    stock: db().collection('inventory').doc('espera1_v1'),
    ana: db().collection('restockRequests').doc('e2e-espera-ana'),
    bia: db().collection('restockRequests').doc('e2e-espera-bia'),
  };
  const variant = { id: 'v1', size: 'queen', fabric: 'Malha', color: '#D8C7A8', colorName: 'Trigo' };
  await refs.product.set({
    name: 'Lençol da Fila',
    category: 'Lençóis',
    active: false,
    images: [],
    variants: [variant],
  });
  await refs.stock.set({
    sku: 'espera1_v1',
    productId: 'espera1',
    variant,
    quantity: 0,
    reserved: 0,
    lowStockThreshold: 1,
    history: [],
  });
  const request = { productId: 'espera1', variantId: 'v1', createdAt: new Date().toISOString() };
  await refs.ana.set({ ...request, email: 'ana-espera@e2e.mikma' });
  await refs.bia.set({ ...request, email: 'bia-espera@e2e.mikma' });
  try {
    await staffLogin(page, 'equipe5@e2e.mikma', 'senha-e2e-123');
    await page.goto('/painel/estoque');
    await expect(page.getByText('2 clientes esperando uma peça voltar')).toBeVisible();
    await page.getByRole('button', { name: 'Ver quais' }).click();
    const card = page.getByRole('button', { name: /Lençol da Fila/ });
    await expect(card).toContainText('2 clientes esperando');
    await expect(card).toContainText('acabou');
  } finally {
    await Promise.all(Object.values(refs).map(ref => ref.delete()));
  }
});
