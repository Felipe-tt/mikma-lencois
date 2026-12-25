import { test, expect } from '@playwright/test';
import { FieldValue } from 'firebase-admin/firestore';

import { db, forgetPasskeys } from './db';
import { prepare, staffLogin } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

// A regra do Firestore aceita do vendedor só os campos da lista dele: as
// telas que ele usa precisam continuar salvando, e dinheiro continua do admin.
test('painel: vendedor salva Configurações e Pesos padrão, mas não o desconto PIX', async ({ page }) => {
  test.setTimeout(120_000);
  const store = db().collection('settings').doc('store');
  const before = (await store.get()).data() ?? {};
  await forgetPasskeys('vendedor@e2e.mikma');
  await staffLogin(page, 'vendedor@e2e.mikma', 'senha-e2e-123');

  try {
    await page.goto('/painel/configuracoes');
    const slogan = page.getByLabel('Slogan');
    await slogan.fill('Conforto direto da fábrica E2E');
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Salvo com sucesso!')).toBeVisible();
    await expect.poll(async () => (await store.get()).get('storeSlogan')).toBe('Conforto direto da fábrica E2E');

    // Desconto PIX é do admin: a gravação inteira é recusada e o valor fica.
    await page
      .getByRole('button', { name: /Entrega/ })
      .first()
      .click();
    await page.getByLabel('Percentual de desconto (%)').fill('50');
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText(/Só o administrador pode mudar desconto PIX/)).toBeVisible();
    expect((await store.get()).get('pixDiscountPct')).toBe(before.pixDiscountPct);

    // Pesos padrão do cadastro de produto: grava o documento inteiro de volta.
    await page.goto('/painel/produtos/p1');
    await page.getByRole('button', { name: /Mais campos/ }).click();
    await page.getByRole('button', { name: 'Editar padrões' }).click();
    await page.locator('#weight-casal').fill('1.3');
    await page.getByRole('button', { name: 'Salvar padrões' }).click();
    await expect(page.getByRole('button', { name: 'Salvar padrões' })).toBeHidden();
    await expect.poll(async () => (await store.get()).get('defaultWeightsBySize.casal')).toBe(1.3);
  } finally {
    await store.set(
      {
        storeSlogan: before.storeSlogan ?? FieldValue.delete(),
        defaultWeightsBySize: before.defaultWeightsBySize ?? FieldValue.delete(),
      },
      { merge: true },
    );
  }
});
