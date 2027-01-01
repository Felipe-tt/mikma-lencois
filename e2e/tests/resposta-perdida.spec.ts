import { expect, test } from '@playwright/test';

import { emptyCart } from './db';
import { addToCart, goToPayment, login, prepare } from './helpers';

/** Pagamento em que a resposta se perde ou chega tarde: ninguém paga duas vezes. */
const EMAIL = 'cliente@e2e.mikma';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('PIX vencido na tela: confere o pagamento antes de oferecer outro código', async ({ page }) => {
  await emptyCart(EMAIL);
  await login(page, EMAIL, 'senha-e2e-123');
  await addToCart(page, 'p1');
  await goToPayment(page);
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  let checks = 0;
  await page.route('**/api/payment/create-pix', async route => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), expiresAt: new Date(Date.now() + 2500).toISOString() },
    });
  });
  await page.route('**/check-payment', async route => {
    checks++;
    await held;
    await route.fulfill({ json: { status: 'pending' } });
  });
  await page
    .getByRole('button', { name: /Pagar .*PIX|Gerar PIX/i })
    .first()
    .click();
  const modal = page.getByRole('dialog', { name: 'Pague com PIX' });
  await expect(modal.getByRole('heading', { name: 'Conferindo o pagamento…' })).toBeVisible({ timeout: 20_000 });
  await expect(modal.getByRole('button', { name: 'Gerar novo PIX' })).toHaveCount(0);
  release();
  await expect(modal.getByText(/Se você já pagou, espere alguns minutos/)).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Gerar novo PIX' })).toBeVisible();
  expect(checks).toBeGreaterThan(0);
});
