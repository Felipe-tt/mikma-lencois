import { test, expect } from '@playwright/test';
import { prepare, staffLogin } from './helpers';
import { forgetPasskeys } from './db';

test.beforeEach(async ({ context }) => { await prepare(context); });

test('painel: IBS e CBS do Simples na aba Nota fiscal, conferidos ao salvar', async ({ page }) => {
  await forgetPasskeys('admin@e2e.mikma');
  await staffLogin(page, 'admin@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/configuracoes');
  await page.getByRole('button', { name: /Nota fiscal/ }).first().click();
  await expect(page.getByText('Reforma tributária: IBS e CBS do Simples')).toBeVisible();
  await expect(page.getByLabel('Início na nota')).toHaveValue('2027-03-01');
  await expect(page.getByLabel('Atividade do Simples (cAtivSN)')).toHaveValue('01');

  // Alíquota inválida não salva (cairia calada em "não informada").
  const cbs = page.getByLabel('Alíquota efetiva da CBS (%)');
  await cbs.fill('1,2,3');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText(/Alíquota da CBS inválida/)).toBeVisible();

  await cbs.fill('1,2345');
  await page.getByLabel('Alíquota efetiva do IBS (%)').fill('0');
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('Salvo com sucesso!')).toBeVisible();

  // Gravou de verdade: volta igual depois de recarregar.
  await page.reload();
  await page.getByRole('button', { name: /Nota fiscal/ }).first().click();
  await expect(page.getByLabel('Alíquota efetiva da CBS (%)')).toHaveValue('1,2345');
  await expect(page.getByLabel('Alíquota efetiva do IBS (%)')).toHaveValue('0');
});
