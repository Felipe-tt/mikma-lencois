import { createHmac } from 'node:crypto';

import { test, expect } from '@playwright/test';

import { cartOf, db, emptyCart, readOrder } from './db';
import { addToCart, charges, continueWithEmail, login, payPix, prepare } from './helpers';

/** Link de acesso do convidado, como o e-mail manda (chave de PII dos testes, ver e2e/run.mjs). */
function guestLink(orderId: string, uid: string, validForMs = 60 * 60_000) {
  const body = `${orderId}.${uid}.${Date.now() + validForMs}`;
  const mac = createHmac('sha256', Buffer.alloc(32, 1)).update(`guest-access:${body}`).digest('base64url');
  return `${Buffer.from(body).toString('base64url')}.${mac}`;
}

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('visitante põe no carrinho sem login e, ao entrar na conta no checkout, o carrinho vai junto', async ({
  page,
}) => {
  await emptyCart('volta@e2e.mikma');

  // Sem tela de login no meio: o produto entra direto, como convidado.
  await page.goto('/produtos/p2');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Entrar na sua conta' })).toHaveCount(0);

  // No checkout, quem já tem conta entra ali mesmo.
  await page.goto('/checkout');
  await expect(page.getByText('Comprando sem cadastro.')).toBeVisible();
  // Nunca se identificou: nada de "Não é você? Sair" (só jogaria fora o carrinho).
  await expect(page.getByRole('button', { name: 'Não é você? Sair' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Já tem conta? Entrar' }).click();
  const modal = page.getByRole('dialog', { name: 'Entrar na sua conta' });
  await modal.locator('#modal-login-email').fill('volta@e2e.mikma');
  await modal.locator('#modal-login-senha').fill('senha-e2e-123');
  await modal.getByRole('button', { name: 'Entrar na minha conta' }).click();

  // Segue no checkout, já na conta, com o produto que estava no carrinho.
  await expect(modal).toHaveCount(0);
  await expect(page.getByText('Comprando sem cadastro.')).toHaveCount(0);
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.getByText('Lençol Queen Malha Areia').first()).toBeVisible();
  await expect.poll(async () => (await cartOf('volta@e2e.mikma')).map(i => i.sku)).toEqual(['p2_v1']);
});

test('visitante entra pelo carrinho, volta para ele e o mesmo item vira uma linha só', async ({ page, browser }) => {
  const email = 'carrinho@e2e.mikma';
  await emptyCart(email);
  // A conta já tinha o mesmo lençol no carrinho, de outro aparelho.
  const other = await browser.newContext();
  await prepare(other);
  const otherPage = await other.newPage();
  await login(otherPage, email, 'senha-e2e-123');
  await addToCart(otherPage, 'p2');
  await other.close();

  // Sem login, põe o mesmo lençol e abre o carrinho.
  await addToCart(page, 'p2');
  await page.goto('/carrinho');
  await page.getByRole('button', { name: 'Entre e seus itens vão junto' }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await expect(page.getByText('Entre para ver seu carrinho.')).toBeVisible();
  await page.fill('#login-email', email);
  await continueWithEmail(page);
  await page.fill('#login-senha', 'senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();

  // Volta para o carrinho (não para a página inicial), já na conta, com as
  // duas peças numa linha só.
  await expect(page).toHaveURL(/\/carrinho$/);
  await expect(page.getByRole('button', { name: 'Entre e seus itens vão junto' })).toHaveCount(0);
  await expect.poll(async () => cartOf(email)).toEqual([expect.objectContaining({ sku: 'p2_v1', quantity: 2 })]);
  await expect(page.getByRole('button', { name: /Aumentar quantidade/ })).toHaveCount(1);
});

test('carrinho mostra o frete pelo CEP e o total já com ele', async ({ page }) => {
  await page.goto('/produtos/p1');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();

  await page.goto('/carrinho');
  await page.getByRole('button', { name: 'Calcular pelo CEP' }).click();
  await page.getByRole('textbox', { name: 'CEP para calcular o frete' }).fill('01310-100');
  await page.getByRole('button', { name: 'Calcular', exact: true }).click();

  // A entrega mais barata (a que o checkout marca) e o total com ela.
  await expect(page.getByText(/Correios PAC · Chega até/)).toBeVisible();
  await expect(page.getByText(/^R\$\s?21,90$/)).toBeVisible();
  // O total e a linha "No PIX" (o cartão tem taxa: o total é o preço no PIX).
  await expect(page.getByText(/^R\$\s?211,80$/)).toHaveCount(2);
  await expect(page.getByRole('listitem').filter({ hasText: /^No PIXR\$\s?211,80$/ })).toBeVisible();

  // No checkout, o endereço já começa pelo CEP digitado no carrinho.
  await page.goto('/checkout');
  await page.fill('#co-name', 'Rita Convidada');
  await page.fill('#co-email', 'rita.convidada@e2e.mikma');
  await page.fill('#co-cpf', '71460238931');
  // Celular preenchido pelo navegador com o +55: o DDD continua o certo.
  await page.fill('#co-phone', '+55 47 99999-8888');
  await expect(page.locator('#co-phone')).toHaveValue('(47) 99999-8888');
  await page.check('#co-terms');
  // Enter no último campo avança para o endereço (o "ir" do teclado).
  await page.locator('#co-phone').press('Enter');
  await expect(page.locator('#co-cep')).toHaveValue('01310-100');

  // Recarregar no endereço: segue no endereço, com o e-mail e o aceite que
  // já tinha dado (antes voltava para a identificação com o e-mail vazio).
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole('button', { name: /rita\.convidada@e2e\.mikma/ })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.locator('#co-cep')).toBeVisible();
});

test('convidado abre o pedido em outro aparelho pelo link do e-mail', async ({ page, browser }) => {
  test.setTimeout(120_000);
  // Compra sem cadastro neste aparelho.
  await page.goto('/produtos/p4');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();
  await page.goto('/checkout');
  await page.fill('#co-name', 'Joana Visitante');
  await page.fill('#co-email', 'joana.visitante@e2e.mikma');
  await page.fill('#co-cpf', '28641503790');
  await page.fill('#co-phone', '47999998888');
  await page.check('#co-terms');
  await page.getByRole('button', { name: 'Continuar para endereço' }).click();
  await page.fill('#co-cep', '01310-100');
  await page.fill('#co-street', 'Avenida Paulista');
  await page.fill('#co-number', '900');
  await page.fill('#co-neighborhood', 'Bela Vista');
  await page.fill('#co-city', 'São Paulo');
  await page.click('#co-state');
  await page.getByRole('option', { name: 'SP', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  await page
    .getByRole('button', { name: /Pagar .* com PIX/ })
    .first()
    .click();
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  const orderId = (await charges()).at(-1)!.externalId!;
  const uid = (await readOrder(orderId)).userId!;

  // Outro aparelho, sem sessão: em vez do login impossível, o link por e-mail.
  const other = await browser.newContext();
  await prepare(other);
  const phone = await other.newPage();
  await phone.goto(`/pedidos/${orderId}`);
  await expect(phone.getByText('Abra o seu pedido')).toBeVisible();
  await phone.getByRole('button', { name: 'Receber link por e-mail' }).click();
  await expect(phone.getByText(/o link chegou no e-mail da compra/)).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Enviar de novo' })).toBeEnabled();

  // O link do e-mail (assinado com a chave de teste) abre o pedido ali.
  await phone.goto(`/pedidos/${orderId}?acesso=${guestLink(orderId, uid)}`);
  await expect(phone.getByText(`#${orderId.slice(-8).toUpperCase()}`).first()).toBeVisible();
  await expect(phone).toHaveURL(new RegExp(`/pedidos/${orderId}$`));
  await expect(phone.getByText('Abra o seu pedido')).toHaveCount(0);

  // "Meus pedidos" também abre para o convidado (antes mandava ao login).
  await phone.goto('/conta/pedidos');
  await expect(phone.getByText('Compras sem cadastro feitas neste aparelho.')).toBeVisible();
  await expect(phone.getByText(`#${orderId.slice(-8).toUpperCase()}`).first()).toBeVisible();
  await other.close();
});

test('convidado avalia o produto do pedido entregue', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.goto('/produtos/p3');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();
  await page.goto('/checkout');
  await page.fill('#co-name', 'Lia Convidada');
  // Erro de digitação no e-mail: o checkout sugere a correção.
  await page.fill('#co-email', 'lia.convidada@gmial.com');
  await page.getByRole('button', { name: 'lia.convidada@gmail.com' }).click();
  await expect(page.locator('#co-email')).toHaveValue('lia.convidada@gmail.com');
  await page.fill('#co-cpf', '90317264516');
  await page.fill('#co-phone', '47999998888');
  await page.check('#co-terms');
  await page.getByRole('button', { name: 'Continuar para endereço' }).click();
  await page.fill('#co-cep', '01310-100');
  await page.fill('#co-street', 'Avenida Paulista');
  await page.fill('#co-number', '950');
  await page.fill('#co-neighborhood', 'Bela Vista');
  await page.fill('#co-city', 'São Paulo');
  // Faltou o estado: o foco vai para ele e o leitor de tela ouve o erro.
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  const state = page.locator('#co-state');
  await expect(state).toBeFocused();
  await expect(state).toHaveAttribute('aria-invalid', 'true');
  await expect(state).toHaveAccessibleDescription(/Escolha o estado/);
  await page.click('#co-state');
  await page.getByRole('option', { name: 'SP', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  // Celular apagado depois de pronto: Pagar volta à etapa com o foco no campo.
  const pay = page.getByRole('button', { name: /Pagar .* com PIX/ }).first();
  await expect(pay).toBeVisible();
  const steps = page.getByRole('button', { name: /Editar$/ });
  await steps.first().click();
  // Abrir a etapa leva o foco ao título; apagar antes disso cai fora do campo.
  await expect(page.locator('#co-step-1')).toBeFocused();
  await page.fill('#co-phone', '');
  await steps.last().click();
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  await pay.click();
  await expect(page.locator('#co-phone')).toBeFocused();
  await page.fill('#co-phone', '47999998888');
  await page.getByRole('button', { name: 'Continuar para endereço' }).click();
  await page.getByRole('button', { name: 'Continuar para entrega' }).click();
  await page
    .getByRole('button', { name: /Pagar .* com PIX/ })
    .first()
    .click();
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  const charge = (await charges()).at(-1)!;
  expect((await payPix(baseURL!, charge.id, charge.externalId!, charge.amount)).status).toBe(200);
  // Entregue (o caminho até aqui é dos testes dos Correios).
  await db().collection('orders').doc(charge.externalId!).update({ status: 'delivered' });

  await page.goto('/produtos/p3#avaliacoes');
  await page.getByRole('button', { name: 'Avaliar produto' }).click();
  // Sem nota escolhida de antemão: a pessoa escolhe.
  await page.getByRole('radio', { name: '5 estrelas' }).click();
  await page.getByPlaceholder(/Conte como foi sua experiência/).fill('Macio e bem costurado.');
  await page
    .getByRole('button', { name: /Publicar|Enviar/ })
    .first()
    .click();
  await expect(page.getByText('Obrigado! Sua avaliação foi publicada.')).toBeVisible();
  await expect(page.getByText('Macio e bem costurado.')).toBeVisible();
});

test('link do convidado adulterado, vencido ou de pedido que está numa conta não abre o pedido', async ({ page }) => {
  test.setTimeout(90_000);
  // Pedido de uma conta com e-mail, direto no banco: o link de convidado não serve para ele.
  const account = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const now = new Date().toISOString();
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: account.id,
      status: 'paid',
      customerName: 'Maria Souza',
      customerEmail: 'cliente@e2e.mikma',
      items: [
        {
          productId: 'p4',
          productName: 'Fronha Avulsa Malha Azul',
          sku: 'p4_v1',
          variant: { id: 'v1', size: 'unico', fabric: 'Malha', colorName: 'Azul' },
          quantity: 1,
          unitPrice: 3990,
        },
      ],
      address: account.get('address'),
      totalCents: 6180,
      delivery: { carrier: 'correios_pac', priceCents: 2190 },
      payment: { method: 'pix', txId: 'pix_char_link', paidAt: now },
      createdAt: now,
      timeline: [],
    });
  const orderNumber = `#${orderRef.id.slice(-8).toUpperCase()}`;
  async function openWith(access: string, error: RegExp) {
    await page.goto(`/pedidos/${orderRef.id}?acesso=${access}`);
    await expect(page.getByText('Abra o seu pedido')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: error })).toBeVisible();
    await expect(page.getByText(orderNumber)).toHaveCount(0);
  }

  // Assinatura trocada (alguém montou o link na mão).
  const [body] = guestLink(orderRef.id, account.id).split('.');
  await openWith(`${body}.${'A'.repeat(43)}`, /Este link venceu ou não vale mais/);
  // Assinatura certa, mas vencido.
  await openWith(guestLink(orderRef.id, account.id, -60_000), /Este link venceu ou não vale mais/);
  // Assinatura certa e no prazo, mas o pedido é de uma conta com e-mail: entra com a senha.
  await openWith(guestLink(orderRef.id, account.id), /Este pedido agora está numa conta/);
});

test('só lençol no carrinho: oferece a fronha, que entra dali mesmo', async ({ page }) => {
  await page.goto('/produtos/p2');
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await expect(page.getByText(/adicionado|no carrinho/i).first()).toBeVisible();

  await page.goto('/carrinho');
  const offer = page.getByRole('region', { name: 'Fronha para combinar' });
  await offer.getByRole('button', { name: 'Adicionar Fronha Avulsa Malha Azul' }).click();
  // Entra na lista, e a oferta fica no lugar com o foco no mesmo botão.
  await expect(page.getByRole('button', { name: 'Aumentar quantidade de Fronha Avulsa Malha Azul' })).toBeVisible();
  await expect(offer.getByRole('button', { name: 'Fronha Avulsa Malha Azul no carrinho' })).toBeFocused();

  // Com fronha no carrinho, quem volta não vê a oferta.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Aumentar quantidade de Fronha Avulsa Malha Azul' })).toBeVisible();
  await expect(offer).toHaveCount(0);
});
