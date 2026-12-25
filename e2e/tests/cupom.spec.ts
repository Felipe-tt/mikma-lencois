import { test, expect } from '@playwright/test';

import { db, emptyCart } from './db';
import { addToCart, charges, goToPayment, login, payPix, prepare } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('cupom de 1 uso por cliente: vale na primeira compra e depois não', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const code = `UMAVEZ${Date.now().toString(36).toUpperCase()}`;
  await db().collection('coupons').doc(code).set({
    code,
    type: 'percent',
    value: 10,
    minOrderCents: 0,
    maxUses: 100,
    usedCount: 0,
    active: true,
    expiresAt: null,
    maxUsesPerCustomer: 1,
    firstPurchaseOnly: false,
  });
  await emptyCart('cliente@e2e.mikma');
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');

  async function aplicar() {
    await page.goto('/carrinho');
    await page.getByRole('button', { name: /Adicionar cupom/ }).click();
    await page.getByPlaceholder('Código do cupom').fill(code);
    await page.getByRole('button', { name: 'Aplicar' }).click();
  }

  // Primeira vez: o cupom entra e o PIX sai com desconto.
  await addToCart(page, 'p1');
  await aplicar();
  await expect(page.getByText(code).first()).toBeVisible();
  const payPixButton = await goToPayment(page);
  await page.getByRole('radio', { name: /PIX/ }).first().check();
  const before = (await charges()).length;
  await payPixButton.click();
  await expect.poll(async () => (await charges()).length).toBeGreaterThan(before);
  const charge = (await charges()).at(-1)!;
  expect((await payPix(baseURL!, charge.id, charge.externalId!, charge.amount)).status).toBe(200);
  await expect(page.getByText('Pagamento confirmado').first()).toBeVisible();

  const order = (await db().collection('orders').doc(charge.externalId!).get()).data()!;
  expect(order.couponCode).toBe(code);
  expect(order.couponDiscountCents).toBeGreaterThan(0);
  const coupon = await db().collection('coupons').doc(code).get();
  expect(coupon.get('usedCount')).toBe(1);
  const uso = await db().collection('coupons').doc(code).collection('clientes').doc(order.userId).get();
  expect(uso.get('usos')).toBe(1);
  // O cupom usado sai do carrinho.
  expect((await db().collection('carts').doc(order.userId).get()).get('couponCode')).toBeUndefined();

  // Segunda compra: o mesmo cliente não consegue usar de novo.
  await addToCart(page, 'p1');
  await aplicar();
  await expect(page.getByText('Você já usou este cupom')).toBeVisible();
});

/** Cupom de 10% válido por enquanto; o teste faz ele vencer. */
async function cupomQueVence(prefixo: string) {
  const code = `${prefixo}${Date.now().toString(36).toUpperCase()}`;
  const ref = db().collection('coupons').doc(code);
  await ref.set({
    code,
    type: 'percent',
    value: 10,
    minOrderCents: 0,
    maxUses: 100,
    usedCount: 0,
    active: true,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    maxUsesPerCustomer: null,
    firstPurchaseOnly: false,
  });
  return { code, vence: () => ref.update({ expiresAt: new Date(Date.now() - 60_000).toISOString() }) };
}

test('cupom vencido guardado no carrinho: sai do resumo e o PIX sai sem desconto', async ({ page }) => {
  test.setTimeout(180_000);
  const email = 'cupom-vencido@e2e.mikma';
  const { code, vence } = await cupomQueVence('VENCIDO');
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await addToCart(page, 'p1');
  // Aplicado numa visita anterior; venceu antes de a cliente voltar ao carrinho.
  const uid = (await db().collection('users').where('email', '==', email).limit(1).get()).docs[0].id;
  await db().collection('carts').doc(uid).update({ couponCode: code });
  await vence();

  await page.goto('/carrinho');
  await expect(page.getByRole('alert').filter({ hasText: 'Cupom expirado' }).first()).toBeVisible();
  await expect(page.getByText(`Desconto (${code})`)).toHaveCount(0);
  await expect(page.getByText(code, { exact: true })).toHaveCount(0);
  await expect.poll(async () => (await db().collection('carts').doc(uid).get()).get('couponCode') ?? null).toBeNull();

  // O pedido sai sem o desconto do cupom vencido.
  const payPixButton = await goToPayment(page);
  await page.getByRole('radio', { name: /PIX/ }).first().check();
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/payment/create-pix') && r.request().method() === 'POST'),
    payPixButton.click(),
  ]);
  expect(response.status()).toBe(200);
  const { orderId } = (await response.json()) as { orderId: string };
  const order = (await db().collection('orders').doc(orderId).get()).data()!;
  expect(order.couponCode).toBeUndefined();
  expect(order.couponDiscountCents).toBe(0);
  expect((await db().collection('coupons').doc(code).get()).get('usedCount')).toBe(0);
});

test('cupom que vence com o carrinho aberto: o desconto sai do resumo', async ({ page }) => {
  test.setTimeout(120_000);
  const email = 'cupom-vencido@e2e.mikma';
  const { code, vence } = await cupomQueVence('VENCE');
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await addToCart(page, 'p1');
  await page.goto('/carrinho');
  await page.getByRole('button', { name: /Adicionar cupom/ }).click();
  await page.getByPlaceholder('Código do cupom').fill(code);
  await page.getByRole('button', { name: 'Aplicar' }).click();
  await expect(page.getByText(`Desconto (${code})`)).toBeVisible();

  // Vence com a página aberta; a cliente muda a quantidade e o carrinho confere de novo.
  await vence();
  await page.getByRole('button', { name: 'Aumentar' }).first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Cupom expirado' }).first()).toBeVisible();
  await expect(page.getByText(`Desconto (${code})`)).toHaveCount(0);
  const uid = (await db().collection('users').where('email', '==', email).limit(1).get()).docs[0].id;
  await expect.poll(async () => (await db().collection('carts').doc(uid).get()).get('couponCode') ?? null).toBeNull();
});
