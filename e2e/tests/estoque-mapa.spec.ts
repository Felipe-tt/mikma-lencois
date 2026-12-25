import { test, expect } from '@playwright/test';

import { forgetPasskeys } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: estoque por tamanho mostra as pilhas, abre a foto e lembra a tela escolhida', async ({ page }) => {
  await forgetPasskeys('equipe5@e2e.mikma');
  await staffLogin(page, 'equipe5@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/estoque');

  await expect(page.getByRole('tab', { name: 'Ver estoque' })).toHaveAttribute('aria-selected', 'true');
  const tamanhos = page.getByRole('tablist', { name: 'Tamanho' });
  // Berço só aparece com produto de berço cadastrado (o seed não tem).
  await expect(tamanhos.getByRole('tab', { name: /Berço/ })).toHaveCount(0);
  await tamanhos.getByRole('tab', { name: /Casal/ }).click();
  const casal = page.getByRole('tabpanel', { name: 'Casal' });
  await expect(casal.getByRole('heading', { name: 'Casal' })).toBeVisible();

  await casal.getByRole('button', { name: /^\d+ peças? Branco( Acabando)?\. Ver foto$/ }).click();
  const detalhe = page.getByRole('dialog', { name: 'Lençol Casal Malha Branco' });
  await expect(detalhe.getByText('Para vender')).toBeVisible();

  // Gerar etiqueta abre as etiquetas com a mesma peça já escolhida.
  await detalhe.getByRole('link', { name: 'Gerar etiqueta' }).click();
  await page.waitForURL(/\/painel\/estoque\/pecas\?etiquetar=/);
  await expect(page.getByRole('tab', { name: 'Etiquetar' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Trocar de peça' })).toBeVisible();
  await expect(page.getByText('Lençol Casal Malha Branco').first()).toBeVisible();
  await expect(page.getByRole('radio', { name: /Não, já estavam na loja/ })).toBeChecked();
  await page.goto('/painel/estoque');
  await tamanhos.getByRole('tab', { name: /Casal/ }).click();
  await casal.getByRole('button', { name: /^\d+ peças? Branco( Acabando)?\. Ver foto$/ }).click();
  await detalhe.getByRole('button', { name: 'Vender / Chegou' }).click();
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
