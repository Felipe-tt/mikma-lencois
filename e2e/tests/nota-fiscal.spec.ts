import { createHash, randomBytes } from 'crypto';

import { test, expect } from '@playwright/test';

import { db, forgetPasskeys } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('painel: IBS e CBS do Simples na aba Nota fiscal, conferidos ao salvar', async ({ page }) => {
  await forgetPasskeys('admin@e2e.mikma');
  await staffLogin(page, 'admin@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/configuracoes');
  await page
    .getByRole('button', { name: /Nota fiscal/ })
    .first()
    .click();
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
  await page
    .getByRole('button', { name: /Nota fiscal/ })
    .first()
    .click();
  await expect(page.getByLabel('Alíquota efetiva da CBS (%)')).toHaveValue('1,2345');
  await expect(page.getByLabel('Alíquota efetiva do IBS (%)')).toHaveValue('0');
});

test('painel: e-mail da contabilidade salvo fora das configurações públicas', async ({ page }) => {
  await forgetPasskeys('admin@e2e.mikma');
  await staffLogin(page, 'admin@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/configuracoes');
  await page
    .getByRole('button', { name: /Nota fiscal/ })
    .first()
    .click();
  await page.getByLabel('E-mail da contabilidade').fill('Fiscal@Contab-E2E.com.br');
  await page.getByRole('button', { name: 'Salvar e-mail' }).click();
  await expect(page.getByText('E-mail salvo.')).toBeVisible();
  const priv = (await db().collection('nfePrivado').doc('contabilidade').get()).data();
  expect(priv?.email).toBe('fiscal@contab-e2e.com.br');
  const store = (await db().collection('settings').doc('store').get()).data() ?? {};
  expect(JSON.stringify(store)).not.toContain('contab-e2e');
});

test('contabilidade: abre o link do e-mail, digita as alíquotas e salva', async ({ page }) => {
  const token = randomBytes(32).toString('base64url');
  await db()
    .collection('nfePrivado')
    .doc('contabilidade')
    .set(
      {
        email: 'fiscal@contab-e2e.com.br',
        tokenHash: createHash('sha256').update(token).digest('hex'),
        tokenMonth: '2027-03',
        tokenExpiresAt: Date.now() + 86_400_000,
        sends: 1,
        filledMonth: '',
      },
      { merge: true },
    );

  // Sem o link: só pede para abrir pelo e-mail.
  await page.goto('/contabilidade');
  await expect(page.getByText('Abra esta página pelo link do e-mail.')).toBeVisible();

  await page.goto(`/contabilidade#t=${token}`);
  await expect(page.getByRole('heading', { name: 'Alíquotas de março de 2027' })).toBeVisible();
  await page.getByLabel('CBS (%)').fill('1,2,3');
  await page.getByLabel('IBS (%)').fill('0,17');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(/até 4 casas/)).toBeVisible();

  await page.getByLabel('CBS (%)').fill('1,5333');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Pronto, obrigado!')).toBeVisible();
  await expect(page.getByText('As notas de março de 2027 saem com IBS 0,17% e CBS 1,5333%.')).toBeVisible();
  const store = (await db().collection('settings').doc('store').get()).data();
  expect(store).toMatchObject({ nfePIBSSN: '0,17', nfePCBSSN: '1,5333' });

  // Link trocado (saiu o do mês seguinte): o antigo para de valer.
  await db().collection('nfePrivado').doc('contabilidade').set({ tokenHash: 'outro' }, { merge: true });
  await page.reload();
  await expect(page.getByText(/Este link não vale mais/)).toBeVisible();
});
