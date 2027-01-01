import { test, expect } from '@playwright/test';

import { cartOf, db, emptyCart, readOrder } from './db';
import {
  ABACATE,
  addToCart,
  charges,
  expirePix,
  goToPayment,
  login,
  payPix,
  prepare,
  signedWebhook,
  staffLogin,
} from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('cliente compra com PIX, o pagamento confirma e a loja vê o pedido pago', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');

  // Produto → carrinho
  await page.goto('/produtos/p1');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();

  // Checkout: dados, endereço (já salvo), entrega e pagamento
  await page.goto('/checkout');
  await expect(page.getByRole('heading', { name: 'Finalizar compra' })).toBeVisible();
  // Com dados e endereço já salvos o checkout avança sozinho; clica em
  // "Continuar" só enquanto aparecer, até chegar no pagamento.
  // No celular o botão aparece no formulário e na barra fixa: qualquer um serve.
  const payPixButton = page.getByRole('button', { name: /Pagar .* com PIX/ }).first();
  const pixOption = page.getByRole('radio', { name: /PIX/ }).first();
  for (let i = 0; i < 40 && !(await payPixButton.isVisible()); i++) {
    const next = page.getByRole('button', { name: /^Continuar para/ }).first();
    if (await next.isVisible()) await next.click({ timeout: 1_500 }).catch(() => {});
    else await page.waitForTimeout(500);
  }
  await pixOption.check();
  await expect(payPixButton).toBeVisible();
  const before = (await charges()).length;
  await payPixButton.click();

  // PIX gerado na AbacatePay (simulada)
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Copiar código PIX/ }).first()).toBeVisible();
  await expect.poll(async () => (await charges()).length).toBeGreaterThan(before);
  const charge = (await charges()).at(-1)!;
  expect(charge.externalId).toMatch(/^ord_/);
  expect(charge.amount).toBeGreaterThanOrEqual(18990); // produto + frete
  const orderId = charge.externalId!;

  // Webhook assinado: a loja confere a cobrança na "AbacatePay" e confirma
  const res = await payPix(baseURL!, charge.id, orderId, charge.amount);
  expect(res.status).toBe(200);
  await expect(page.getByText('Pagamento confirmado').first()).toBeVisible();

  // Loja: o pedido aparece pago no painel
  const staff = await browser.newContext();
  await prepare(staff);
  const panel = await staff.newPage();
  await staffLogin(panel, 'admin@e2e.mikma', 'senha-e2e-123');
  // Pelo aviso do sino, que leva ao pedido.
  await panel.goto('/painel');
  await panel
    .getByRole('banner')
    .getByRole('button', { name: /^Notificações/ })
    .click();
  await panel.getByText(`Novo pedido pago: #${orderId.slice(-8).toUpperCase()}`).click();
  await panel.waitForURL(`**/painel/pedidos/${orderId}`);
  await expect(panel.getByText('Pago', { exact: true }).first()).toBeVisible();
  await staff.close();
});

test('estorno da cobrança paga em dobro não estorna o pedido', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await emptyCart('cliente@e2e.mikma');
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p1');
  const before = (await charges()).length;
  await (await goToPayment(page)).click();
  await expect.poll(async () => (await charges()).length).toBeGreaterThan(before);
  const charge = (await charges()).at(-1)!;
  const orderId = charge.externalId!;
  expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);
  await expect.poll(async () => (await readOrder(orderId)).status).toBe('paid');

  // O cliente pagou o pedido duas vezes; a loja estorna a segunda cobrança.
  await db()
    .collection('orders')
    .doc(orderId)
    .update({ 'payment.duplicateTxIds': ['pix_char_dobro'] });
  const duplicate = await signedWebhook(baseURL!, 'transparent.refunded', {
    transparent: { id: 'pix_char_dobro', externalId: orderId, status: 'REFUNDED' },
  });
  expect(duplicate.status).toBe(200);
  let order = await readOrder(orderId);
  expect(order.status).toBe('paid');
  expect(order.payment?.refundStatus).toBeUndefined();
  expect(order.timeline?.some(t => /Cobrança em dobro estornada/.test(t.note ?? ''))).toBe(true);

  // Aviso do ambiente de teste para um pedido de produção: ignorado.
  expect(
    (
      await signedWebhook(
        baseURL!,
        'transparent.refunded',
        { transparent: { id: charge.id, externalId: orderId, status: 'REFUNDED' } },
        true,
      )
    ).status,
  ).toBe(200);
  expect((await readOrder(orderId)).payment?.refundStatus).toBeUndefined();

  // Estorno da cobrança que pagou o pedido: aí sim fica estornado.
  expect(
    (
      await signedWebhook(baseURL!, 'transparent.refunded', {
        transparent: { id: charge.id, externalId: orderId, status: 'REFUNDED' },
      })
    ).status,
  ).toBe(200);
  order = await readOrder(orderId);
  expect(order.payment?.refundStatus).toBe('done');
});

test('painel estorna a cobrança paga em dobro e o pedido segue pago', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  await emptyCart('cliente@e2e.mikma');
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p1');
  const before = (await charges()).length;
  await (await goToPayment(page)).click();
  await expect.poll(async () => (await charges()).length).toBeGreaterThan(before);
  const charge = (await charges()).at(-1)!;
  const orderId = charge.externalId!;
  expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);
  await expect.poll(async () => (await readOrder(orderId)).status).toBe('paid');

  // Segunda cobrança do mesmo pedido, paga também: a loja registra o dobro.
  const second = (await (
    await fetch(`${ABACATE}/v2/transparents/create`, {
      method: 'POST',
      headers: { authorization: 'Bearer e2e', 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'PIX', data: { amount: charge.amount, externalId: orderId } }),
    })
  ).json()) as { data: { id: string } };
  expect((await payPix(baseURL!, second.data.id, orderId, charge.amount)).status).toBe(200);
  await expect.poll(async () => (await readOrder(orderId)).payment?.duplicateTxIds ?? []).toContain(second.data.id);

  const staff = await browser.newContext();
  await prepare(staff);
  const panel = await staff.newPage();
  await staffLogin(panel, 'admin@e2e.mikma', 'senha-e2e-123');
  await panel.goto(`/painel/pedidos/${orderId}`);
  await expect(panel.getByText('O cliente pagou este pedido duas vezes')).toBeVisible();
  await panel.getByRole('button', { name: /Estornar cobrança em dobro/ }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Estornar agora' }).click();
  await expect(panel.getByText('O cliente pagou este pedido duas vezes')).toHaveCount(0);

  const order = await readOrder(orderId);
  expect(order.status).toBe('paid');
  expect(order.payment?.refundStatus).toBeUndefined();
  expect(order.payment?.duplicateRefundedTxIds).toContain(second.data.id);
  // Valor da cobrança a mais guardado para o e-mail da devolução.
  expect(order.payment?.duplicateCents?.[second.data.id]).toBe(charge.amount);
  expect((await charges()).find(c => c.id === second.data.id)?.status).toBe('REFUNDED');
  expect((await charges()).find(c => c.id === charge.id)?.status).toBe('PAID');
  await staff.close();
});

test('webhook com assinatura falsa é recusado e não paga nada', async ({ request }) => {
  const res = await request.post('/api/payment/webhook', {
    headers: { 'content-type': 'application/json', 'x-abacatepay-signature': 'falsa' },
    data: {
      event: 'transparent.completed',
      data: { transparent: { id: 'pix_char_x', externalId: 'ord_x', status: 'PAID' } },
    },
  });
  expect(res.status()).toBe(401);
});

test('PIX venceu e o cliente refez a compra: pago o pedido novo, o velho sai sozinho', async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(180_000);
  await emptyCart('refaz@e2e.mikma');
  await login(page, 'refaz@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p3');

  // Primeiro pedido: o PIX vence sem pagamento.
  await (await goToPayment(page)).click();
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  const first = (await charges()).at(-1)!;
  const oldId = first.externalId!;
  await expirePix(first.id);
  await db()
    .collection('orders')
    .doc(oldId)
    .update({ 'payment.expiresAt': new Date(Date.now() - 5 * 60_000).toISOString() });
  expect(
    (
      await request.get('/api/cron/expire-orders', { headers: { 'x-cron-secret': 'e2e_cron_secret_0123456789' } })
    ).status(),
  ).toBe(200);
  await expect.poll(async () => (await readOrder(oldId)).status).toBe('payment_expired');

  // O produto continua no carrinho: o cliente refaz e paga.
  await (await goToPayment(page)).click();
  await expect.poll(async () => (await charges()).at(-1)!.externalId).not.toBe(oldId);
  const second = (await charges()).at(-1)!;
  expect((await payPix(baseURL!, second.id, second.externalId!, second.amount)).status).toBe(200);

  // O pedido velho sai da lista sem cobrar nada nem mandar "pedido cancelado".
  await expect.poll(async () => (await readOrder(second.externalId!)).status).toBe('paid');
  await expect.poll(async () => (await readOrder(oldId)).status).toBe('cancelled');
  expect((await readOrder(oldId)).replacedBy).toBe(second.externalId);
});

test('PIX pago depois de vencer: avisa que a loja confere e não oferece outro', async ({ page, baseURL, request }) => {
  test.setTimeout(180_000);
  await emptyCart('refaz@e2e.mikma');
  await login(page, 'refaz@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p3');
  await (await goToPayment(page)).click();
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  const charge = (await charges()).at(-1)!;
  const orderId = charge.externalId!;
  await expirePix(charge.id);
  await db()
    .collection('orders')
    .doc(orderId)
    .update({ 'payment.expiresAt': new Date(Date.now() - 5 * 60_000).toISOString() });
  await request.get('/api/cron/expire-orders', { headers: { 'x-cron-secret': 'e2e_cron_secret_0123456789' } });
  await expect.poll(async () => (await readOrder(orderId)).status).toBe('payment_expired');
  expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);

  await page.goto(`/pedidos/${orderId}`);
  await expect(page.getByText(/não precisa pagar de novo/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gerar novo PIX' })).toHaveCount(0);
  await page.goto('/conta/pedidos');
  await expect(page.getByText(/não precisa pagar de novo/).first()).toBeVisible();
});

test('modal do PIX no celular fecha pelo voltar e tocando fora, e leva ao pedido', async ({ page }) => {
  test.setTimeout(180_000);
  await emptyCart('refaz@e2e.mikma');
  await login(page, 'refaz@e2e.mikma', 'senha-e2e-123');

  // Voltar do celular: fecha o modal e abre o pedido, sem sair do site.
  await addToCart(page, 'p3');
  const payButton = await goToPayment(page);
  // No instante em que o modal entra na página, o voltar já precisa ser dele:
  // a entrada no histórico vinha um pouco depois, e um voltar rápido saía do site.
  const entriesAdded = page.evaluate(
    () =>
      new Promise<number>(resolve => {
        const before = history.length;
        new MutationObserver((_, observer) => {
          if (!document.getElementById('pix-modal-title')) return;
          observer.disconnect();
          resolve(history.length - before);
        }).observe(document.body, { childList: true, subtree: true });
      }),
  );
  await payButton.click();
  const modal = page.getByRole('dialog', { name: /Pague com PIX/ });
  await expect(modal).toBeVisible();
  expect(await entriesAdded).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/pedidos\/ord_/);
  await expect(modal).toBeHidden();

  // Tocar fora do modal: o mesmo.
  await addToCart(page, 'p3');
  await (await goToPayment(page)).click();
  await expect(modal).toBeVisible();
  await page.mouse.click(20, 20);
  await expect(page).toHaveURL(/\/pedidos\/ord_/);
  await expect(modal).toBeHidden();
});

test('checkout com PIX: o pedido gravado e a cobrança batem com o carrinho, o endereço e o frete escolhido', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = 'pix-certo@e2e.mikma';
  const user = (await db().collection('users').where('email', '==', email).limit(1).get()).docs[0];
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await addToCart(page, 'p2'); // Lençol Queen, R$ 259,90
  await addToCart(page, 'p4'); // Fronha avulsa, R$ 39,90
  const reservedOf = async (sku: string) =>
    ((await db().collection('inventory').doc(sku).get()).get('reserved') as number | undefined) ?? 0;
  const before = { p2: await reservedOf('p2_v1'), p4: await reservedOf('p4_v1') };

  // SEDEX do contrato (simulado): R$ 31,27. Produtos R$ 299,80, total R$ 331,07.
  const payPixButton = await goToPayment(page);
  const sedex = page
    .getByRole('radiogroup', { name: 'Opção de entrega' })
    .getByRole('radio', { name: /Correios SEDEX/ });
  await sedex.click();
  await expect(sedex).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /PIX/ }).first().check();
  await expect(payPixButton).toContainText(/R\$\s?331,07/);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/payment/create-pix') && r.request().method() === 'POST'),
    payPixButton.click(),
  ]);
  expect(response.status()).toBe(200);
  const { orderId } = (await response.json()) as { orderId: string };
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();

  const order = (await db().collection('orders').doc(orderId).get()).data()!;
  expect(order).toMatchObject({
    userId: user.id,
    customerEmail: email,
    status: 'pending_payment',
    productsCents: 29980,
    shippingCents: 3127,
    couponDiscountCents: 0,
    pixDiscountCents: 0,
    totalCents: 33107,
    selectedShipping: { carrier: 'correios_sedex', priceCents: 3127 },
    delivery: { carrier: 'correios_sedex', priceCents: 3127 },
    address: { cep: expect.stringMatching(/^01310-?100$/), number: '8300', city: 'São Paulo', state: 'SP' },
    payment: { method: 'pix' },
  });
  const items = (order.items as Array<{ sku: string; quantity: number; unitPrice: number }>)
    .map(i => ({ sku: i.sku, quantity: i.quantity, unitPrice: i.unitPrice }))
    .sort((a, b) => a.sku.localeCompare(b.sku));
  expect(items).toEqual([
    { sku: 'p2_v1', quantity: 1, unitPrice: 25990 },
    { sku: 'p4_v1', quantity: 1, unitPrice: 3990 },
  ]);

  // A cobrança na AbacatePay é do pedido e do valor dele, nem mais nem menos.
  await expect.poll(async () => (await charges()).some(c => c.externalId === orderId)).toBe(true);
  const charge = (await charges()).filter(c => c.externalId === orderId);
  expect(charge).toHaveLength(1);
  expect(charge[0].amount).toBe(33107);

  // As peças ficam reservadas para este pedido até o PIX vencer ou ser pago.
  expect(await reservedOf('p2_v1')).toBe(before.p2 + 1);
  expect(await reservedOf('p4_v1')).toBe(before.p4 + 1);
});

test('produto que saiu do catálogo no carrinho aparece indisponível e não deixa seguir', async ({ page }) => {
  // As regras só deixam o cliente ler produto à venda: o inativo (m1) não
  // pode derrubar a checagem do carrinho nem passar para o pagamento.
  const user = await db().collection('users').where('email', '==', 'fora-catalogo@e2e.mikma').limit(1).get();
  const item = (productId: string, productName: string, unitPrice: number, size: string) => ({
    productId,
    productName,
    sku: `${productId}_v1`,
    quantity: 1,
    unitPrice,
    image: '/hero-mikma.jpg',
    variant: { id: 'v1', size, fabric: 'Malha', color: '#FFFFFF', colorName: 'Branco' },
  });
  await db()
    .collection('carts')
    .doc(user.docs[0].id)
    .set({
      items: [
        item('p1', 'Lençol Casal Malha Branco', 18990, 'casal'),
        item('m1', 'Lençol Solteiro Malha Teste A', 9990, 'solteiro'),
      ],
      couponCode: null,
      updatedAt: new Date().toISOString(),
    });
  await login(page, 'fora-catalogo@e2e.mikma', 'senha-e2e-123');
  await page.goto('/carrinho');
  await expect(page.getByText('Produto não está mais disponível, remova do carrinho').first()).toBeVisible();
  await expect(page.getByText('Lençol Casal Malha Branco').first()).toBeVisible();
  // O checkout confere de novo e manda de volta ao carrinho.
  await page.goto('/checkout');
  await page.waitForURL(/\/carrinho$/);
});

test('dois toques rápidos no + do carrinho somam dois, e o − no 1 vira remover', async ({ page }) => {
  test.setTimeout(120_000);
  const email = 'cliente@e2e.mikma';
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await addToCart(page, 'p4');
  await page.goto('/carrinho');
  const plus = page.getByRole('button', { name: 'Aumentar quantidade de Fronha Avulsa Malha Azul' }).first();
  // Antes os dois toques mandavam a mesma quantidade e valiam um só.
  await plus.click();
  await plus.click();
  await expect.poll(async () => (await cartOf(email)).find(i => i.sku === 'p4_v1')?.quantity).toBe(3);
  await expect(
    page.getByRole('button', { name: 'Diminuir quantidade de Fronha Avulsa Malha Azul' }).first(),
  ).toBeVisible();
  await emptyCart(email);
  await addToCart(page, 'p4');
  await page.goto('/carrinho');
  await expect(
    page.getByRole('button', { name: 'Aumentar quantidade de Fronha Avulsa Malha Azul' }).first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Diminuir quantidade/ })).toHaveCount(0);
  await emptyCart(email);
});

test('checkout: trocar o CEP não deixa sobra do endereço antigo', async ({ page }) => {
  test.setTimeout(120_000);
  const email = 'cliente@e2e.mikma';
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await addToCart(page, 'p4');
  // CEP com rua, CEP da cidade toda e serviço fora do ar.
  await page.route('https://viacep.com.br/**', r => {
    const cep = r.request().url().match(/\d{8}/)?.[0];
    if (cep === '01310100') {
      return r.fulfill({
        json: { logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' },
      });
    }
    if (cep === '89107000') {
      return r.fulfill({ json: { logradouro: '', bairro: '', localidade: 'Pomerode', uf: 'SC' } });
    }
    return r.abort();
  });
  await page.goto('/checkout');
  await page.getByRole('heading', { name: 'Finalizar compra' }).waitFor();
  const cep = page.locator('#co-cep');
  const edit = page.getByRole('button', { name: /Endereço.*Editar$/ });
  const next = page.getByRole('button', { name: /^Continuar para/ }).first();
  await expect(async () => {
    if (await cep.isVisible()) return;
    await ((await edit.isVisible()) ? edit : next).click({ timeout: 1_500 });
    await expect(cep).toBeVisible({ timeout: 1_500 });
  }).toPass();
  await cep.fill('01310-100');
  await expect(page.locator('#co-street')).toHaveValue('Avenida Paulista');
  await page.fill('#co-number', '900');
  await page.fill('#co-complement', 'Apto 12');

  await cep.fill('89107-000');
  await expect(page.getByText('Esse CEP é da cidade toda. Preencha a rua e o bairro.')).toBeVisible();
  for (const field of ['street', 'number', 'complement', 'neighborhood']) {
    await expect(page.locator(`#co-${field}`)).toHaveValue('');
  }
  await expect(page.locator('#co-city')).toHaveValue('Pomerode');

  // CEP de Pomerode com a UF de outro estado: não segue para a entrega.
  await page.fill('#co-street', 'Rua das Flores');
  await page.fill('#co-number', '10');
  await page.fill('#co-neighborhood', 'Centro');
  await page.click('#co-state');
  await page.getByRole('option', { name: 'SP', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  await expect(page.getByText('Esse CEP é de Pomerode, SC. Confira o CEP ou a UF.')).toBeVisible();
  await expect(cep).toBeFocused();
  await page.click('#co-state');
  await page.getByRole('option', { name: 'SC', exact: true }).click();
  await expect(cep).not.toHaveAttribute('aria-invalid', 'true');

  await cep.fill('88000-000');
  await expect(page.getByText('Não deu para buscar o CEP agora. Preencha o endereço abaixo.')).toBeVisible();
  await expect(page.locator('#co-city')).toHaveValue('');
  await emptyCart(email);
});

test('"Comprar agora", voltar e tocar de novo não vira duas unidades', async ({ page }) => {
  test.setTimeout(120_000);
  const email = 'cliente@e2e.mikma';
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  for (let i = 0; i < 2; i++) {
    await page.goto('/produtos/p4');
    await page
      .getByRole('button', { name: /^Comprar agora/ })
      .filter({ visible: true })
      .first()
      .click();
    await page.waitForURL(/\/checkout$/);
  }
  expect((await cartOf(email)).find(l => l.sku === 'p4_v1')?.quantity).toBe(1);
  await emptyCart(email);
});

test('"Comprar agora" de peça vendida com a página aberta avisa ali, sem ir ao checkout', async ({ page }) => {
  const email = 'cliente@e2e.mikma';
  await emptyCart(email);
  await login(page, email, 'senha-e2e-123');
  await page.goto('/produtos/p4');
  const buy = page
    .getByRole('button', { name: /^Comprar agora/ })
    .filter({ visible: true })
    .first();
  await expect(buy).toBeEnabled();
  await page.route('**/api/stock?*', route => route.fulfill({ json: { p4_v1: 0 } }));
  await buy.click();
  await expect(
    page
      .getByText(/Este item acabou de esgotar/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/produtos\/p4/);
  expect(await cartOf(email)).toHaveLength(0);
});
