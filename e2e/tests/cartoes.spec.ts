import { test, expect } from '@playwright/test';

import { db, emptyCart, readOrder } from './db';
import { addToCart, charges, goToPayment, login, prepare } from './helpers';
import { cardAddressKey, cardAddressTag, sealCardToken } from '../../src/lib/payments/savedCards';

/**
 * Cartões salvos (one click buy): a conta paga com um cartão guardado sem
 * digitar nada, e cuida da lista em Minha conta (apelido, padrão, remover).
 * O cardToken fica cifrado no servidor e amarrado ao documento; no Modo
 * Teste o do 4242 é dev_card_4242, e a AbacatePay simulada recusa qualquer
 * outro com "Card token not found". Um toque só vale para endereços onde o
 * cartão já pagou, e uma cobrança por vez em cada cartão.
 */

const EMAIL = 'cartao-salvo@e2e.mikma';
const PASSWORD = 'senha-e2e-123';
// Mesma chave do servidor dos testes (e2e/run.mjs).
process.env.PII_ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString('base64');

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

async function uid(): Promise<string> {
  const snap = await db().collection('users').where('email', '==', EMAIL).limit(1).get();
  return snap.docs[0]!.id;
}

// Endereço do cadastro da conta (e2e/seed.mjs).
const HOME = cardAddressKey({ cep: '01310100', number: '9100' });
const OTHER = cardAddressKey({ cep: '89010000', number: '1' });
const VISA_ID = 'sc_e2eVisa4242aaaaaaaa';

/**
 * Começa com dois cartões: o Visa 4242 (padrão, já pagou em `visaAddress`)
 * e um Master que não vale mais.
 */
async function seedCards(visaAddress = HOME, extra: Record<string, unknown> = {}) {
  const owner = await uid();
  const old = await db().collection('savedCards').where('uid', '==', owner).get();
  await Promise.all(old.docs.map(d => d.ref.delete()));
  const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  await db()
    .collection('savedCards')
    .doc(VISA_ID)
    .set({
      uid: owner,
      env: 'live',
      tokenEnc: sealCardToken('dev_card_4242', { id: VISA_ID, uid: owner, env: 'live' }),
      brand: 'VISA',
      lastFour: '4242',
      label: '',
      isDefault: true,
      createdAt: at(30),
      lastUsedAt: at(10),
      addressTags: [cardAddressTag(owner, visaAddress)],
      chargingUntil: null,
      ...extra,
    });
  await db()
    .collection('savedCards')
    .doc('sc_e2eMasterVencidobbbb')
    .set({
      uid: owner,
      env: 'live',
      tokenEnc: sealCardToken('dev_card_vencido', { id: 'sc_e2eMasterVencidobbbb', uid: owner, env: 'live' }),
      brand: 'MASTERCARD',
      lastFour: '5454',
      label: 'Cartão antigo',
      isDefault: false,
      createdAt: at(60),
      lastUsedAt: at(40),
      addressTags: [cardAddressTag(owner, HOME)],
      chargingUntil: null,
    });
}

/** Carrinho com p1, no pagamento com cartão. */
async function toCardPayment(page: import('@playwright/test').Page) {
  await emptyCart(EMAIL);
  await login(page, EMAIL, PASSWORD);
  await addToCart(page, 'p1');
  await goToPayment(page);
  await page.getByRole('radio', { name: /Cartão de crédito/ }).click();
  return page.getByRole('radiogroup', { name: 'Pagar com' });
}

test('compra com o cartão salvo, sem digitar, e o que não vale mais sai da lista', async ({ page }) => {
  test.setTimeout(180_000);
  await seedCards();
  const payWith = await toCardPayment(page);
  const visa = payWith.getByRole('radio', { name: /Visa •••• 4242/ });
  const master = payWith.getByRole('radio', { name: /Mastercard •••• 5454/ });
  // O padrão vem escolhido; o cartão nunca aparece inteiro.
  await expect(visa).toHaveAttribute('aria-checked', 'true');
  await expect(payWith.getByRole('radio', { name: 'Usar outro cartão' })).toBeVisible();
  await expect(page.getByText(/Cobrado no cartão salvo/)).toBeVisible();

  // Cartão vencido na AbacatePay: some da lista e o cliente escolhe outro.
  await master.click();
  await page
    .getByRole('button', { name: /Pagar .* com cartão/ })
    .first()
    .click();
  await expect(page.getByText('Esse cartão não está mais disponível. Use outro cartão.').first()).toBeVisible();
  await expect(master).toHaveCount(0);
  await expect
    .poll(async () => (await db().collection('savedCards').doc('sc_e2eMasterVencidobbbb').get()).exists)
    .toBe(false);

  // Volta para o Visa e paga com um clique.
  await visa.click();
  await expect(visa).toHaveAttribute('aria-checked', 'true');
  const before = (await charges()).length;
  await page
    .getByRole('button', { name: /Pagar .* com cartão/ })
    .first()
    .click();
  await page.waitForURL(/\/pedidos\/ord_/, { timeout: 30_000 });
  const orderId = new URL(page.url()).pathname.split('/').at(-1)!;

  const charge = (await charges()).at(-1) as unknown as { amount: number; paidWith: string };
  expect((await charges()).length).toBeGreaterThan(before);
  expect(charge.paidWith, 'cobrou o cartão salvo (cardToken), não um ctok_').toBe('saved');
  const order = await readOrder(orderId);
  expect(order.status).toBe('paid');
  expect(order.totalCents).toBe(charge.amount);
  expect(order.timeline?.some(t => /Cartão salvo VISA final 4242/.test(t.note ?? ''))).toBe(true);
  // Trava solta depois da cobrança, e o uso marcado.
  const visaDoc = (await db().collection('savedCards').doc(VISA_ID).get()).data()!;
  expect(visaDoc.chargingUntil).toBeNull();
  expect(String(visaDoc.tokenEnc)).not.toContain('dev_card');
});

test('endereço novo: o cartão salvo não cobra com um toque, pede o cartão digitado', async ({ page }) => {
  test.setTimeout(180_000);
  await seedCards(OTHER);
  const payWith = await toCardPayment(page);
  const visa = payWith.getByRole('radio', { name: /Visa •••• 4242/ });
  await expect(visa).toHaveAttribute('aria-checked', 'true');
  const before = (await charges()).length;
  await page
    .getByRole('button', { name: /Pagar .* com cartão/ })
    .first()
    .click();
  await expect(page.getByText(/Endereço novo: por segurança, digite o cartão/).first()).toBeVisible();
  await expect(payWith.getByRole('radio', { name: 'Usar outro cartão' })).toHaveAttribute('aria-checked', 'true');
  expect((await charges()).length, 'nenhuma cobrança no cartão salvo').toBe(before);
});

test('uma cobrança por vez no cartão salvo (clique duplo, outra aba)', async ({ page }) => {
  test.setTimeout(180_000);
  await seedCards(HOME, { chargingUntil: new Date(Date.now() + 60_000).toISOString() });
  const payWith = await toCardPayment(page);
  await expect(payWith.getByRole('radio', { name: /Visa •••• 4242/ })).toHaveAttribute('aria-checked', 'true');
  const before = (await charges()).length;
  await page
    .getByRole('button', { name: /Pagar .* com cartão/ })
    .first()
    .click();
  await expect(page.getByText(/Já tem um pagamento com este cartão em andamento/).first()).toBeVisible();
  expect((await charges()).length).toBe(before);
});

test('Minha conta: renomeia, troca o padrão e remove um cartão', async ({ page }) => {
  test.setTimeout(120_000);
  await seedCards();
  await login(page, EMAIL, PASSWORD);
  await page.goto('/conta');
  await page.getByRole('link', { name: /Cartões salvos/ }).click();
  await expect(page.getByRole('heading', { name: 'Cartões salvos' })).toBeVisible();

  const visa = page.getByRole('listitem').filter({ hasText: 'Visa •••• 4242' });
  const master = page.getByRole('listitem').filter({ hasText: 'Mastercard •••• 5454' });
  await expect(visa).toContainText('Padrão');
  await expect(master).toContainText('Cartão antigo');

  // Apelido
  await visa.getByRole('button', { name: /Dar um apelido|Editar apelido/ }).click();
  const nickname = visa.getByRole('textbox');
  await nickname.fill('Cartão do dia a dia');
  await visa.getByRole('button', { name: 'Salvar' }).click();
  await expect(visa).toContainText('Cartão do dia a dia');
  await expect
    .poll(async () => (await db().collection('savedCards').doc(VISA_ID).get()).get('label'))
    .toBe('Cartão do dia a dia');

  // Padrão
  await master.getByRole('button', { name: 'Usar como padrão' }).click();
  await expect(master).toContainText('Padrão');
  await expect(visa).not.toContainText('Padrão');
  await expect
    .poll(async () => (await db().collection('savedCards').doc('sc_e2eMasterVencidobbbb').get()).get('isDefault'))
    .toBe(true);
  expect((await db().collection('savedCards').doc(VISA_ID).get()).get('isDefault')).toBe(false);

  // Remover o padrão: confirma, sai, e o outro vira o padrão.
  await master.getByRole('button', { name: 'Remover' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Remover/ })
    .click();
  await expect(master).toHaveCount(0);
  await expect(visa).toContainText('Padrão');
  await expect
    .poll(async () => (await db().collection('savedCards').doc('sc_e2eMasterVencidobbbb').get()).exists)
    .toBe(false);

  // A página não entrega o cardToken: só bandeira, final e apelido.
  expect(await page.content()).not.toContain('dev_card_4242');
});

test('pagou e a resposta se perdeu: a tela abre o pedido pago, com uma cobrança só', async ({ page }) => {
  test.setTimeout(120_000);
  await seedCards();
  const payWith = await toCardPayment(page);
  await expect(payWith.getByRole('radio', { name: /Visa •••• 4242/ })).toHaveAttribute('aria-checked', 'true');
  const before = (await charges()).length;
  await page.route('**/api/payment/create-checkout', async route => {
    await route.fetch();
    await route.abort();
  });
  await page
    .getByRole('button', { name: /Pagar .* com cartão/ })
    .first()
    .click();
  await page.waitForURL(/\/pedidos\/ord_/, { timeout: 30_000 });
  expect((await readOrder(new URL(page.url()).pathname.split('/').at(-1)!)).status).toBe('paid');
  expect((await charges()).length).toBe(before + 1);

  // Voltar depois de pagar não mostra a compra antiga "processando".
  await page.goBack();
  await expect(page).not.toHaveURL(/\/checkout/);
  await expect(page.getByText('Processando pagamento')).toHaveCount(0);
});

test('cartão em análise: a lista não oferece PIX, e a recusa aparece com a página aberta', async ({ page }) => {
  const id = `ord_e2eanalise${Date.now()}`;
  const ref = db().collection('orders').doc(id);
  await ref.set({
    userId: await uid(),
    status: 'pending_payment',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    totalCents: 27000,
    productsCents: 25000,
    shippingCents: 2000,
    items: [{ sku: 'p1_x', productId: 'p1', productName: 'Lençol', quantity: 1, unitPrice: 25000, variant: {} }],
    address: {
      cep: '01310100',
      street: 'Av. Paulista',
      number: '9100',
      neighborhood: 'Bela Vista',
      city: 'São Paulo',
      state: 'SP',
    },
    payment: { method: 'card', installments: 1, onSite: true },
    timeline: [],
  });
  await login(page, EMAIL, PASSWORD);
  await page.goto('/conta/pedidos');
  await expect(page.getByText(/O banco está conferindo o pagamento no cartão/).first()).toBeVisible();
  await page.goto(`/pedidos/${id}`);
  await expect(page.getByText('O banco está conferindo o pagamento.')).toBeVisible();
  await ref.delete();
  await expect(page.getByText('O cartão não foi aprovado')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Voltar ao pagamento' })).toBeVisible();
});

test('lista de cartões que demora não fecha o cartão que a pessoa começou a digitar', async ({ page }) => {
  await seedCards();
  await login(page, EMAIL, PASSWORD);
  await emptyCart(EMAIL);
  await addToCart(page, 'p1');
  let release = () => {};
  const slow = new Promise<void>(resolve => (release = resolve));
  await page.route('**/api/user/cards', async route => {
    await slow;
    await route.continue();
  });
  await goToPayment(page);
  await page
    .getByRole('radio', { name: /Cartão/ })
    .first()
    .click();
  await expect(page.getByRole('radio', { name: /Usar outro cartão/ })).toHaveCount(0);
  release();
  await expect(page.getByRole('radio', { name: /4242/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Usar outro cartão/ })).toBeChecked();
});
