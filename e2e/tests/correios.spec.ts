import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { test, expect, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';

import { db, emptyCart, rawOrder, readOrder, stockOf } from './db';
import { ABACATE, addToCart, charges, goToPayment, login, payPix, prepare, staffLogin } from './helpers';

/**
 * Venda pelos Correios do começo ao fim, com o contrato e o Melhor Envio
 * simulados (e2e/mocks): o cliente vê o frete do contrato, paga, o pedido
 * guarda o serviço e o valor certos, a loja separa, gera a etiqueta, pede a
 * coleta e confirma o despacho com o código de rastreio, e o cliente
 * acompanha e confirma que recebeu.
 *
 * Preços dos simuladores: contrato PAC R$ 21,90 (5 dias) e SEDEX R$ 31,27
 * (1 dia); Melhor Envio PAC R$ 27,50, SEDEX R$ 41,80 e Jadlog R$ 29,90.
 */
const PASSWORD = 'senha-e2e-123';

// Os testes revezam as contas de equipe (e2e/seed.mjs). A passkey de cada
// conta fica guardada entre os logins (ver staffLogin).
let teamIndex = 0;
async function staffPanel(browser: Browser) {
  const email = `equipe${(teamIndex++ % 6) + 1}@e2e.mikma`;
  const staff = await browser.newContext();
  await prepare(staff);
  const panel = await staff.newPage();
  await staffLogin(panel, email, PASSWORD);
  return { staff, panel };
}
const KING_SET = { id: 'p3', cents: 39990 };
const reais = (cents: number) => new RegExp(`R\\$\\s?${(cents / 100).toFixed(2).replace('.', ',')}`);

/** Gera o PIX e devolve o pedido e a cobrança criada na AbacatePay simulada. */
async function payWithPix(page: Page, payPixButton: Locator) {
  await page.getByRole('radio', { name: /PIX/ }).first().check();
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/payment/create-pix') && r.request().method() === 'POST'),
    payPixButton.click(),
  ]);
  expect(response.status(), 'resposta do servidor ao gerar o PIX').toBe(200);
  const { orderId } = (await response.json()) as { orderId: string };
  await expect(page.getByText('Pague com PIX').first()).toBeVisible();
  // Pela referência do pedido, não "a última cobrança": numa segunda tentativa
  // do teste a loja devolve o mesmo PIX, sem criar outra cobrança.
  await expect.poll(async () => (await charges()).some(c => c.externalId === orderId)).toBe(true);
  return { orderId, charge: (await charges()).find(c => c.externalId === orderId)! };
}

/** Muda o objeto no rastreio simulado dos Correios. */
function setTracking(code: string, trackingState: 'postado' | 'entregue') {
  const file = process.env.E2E_CORREIOS_STATE!;
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8') || '{}') : {};
  writeFileSync(file, JSON.stringify({ ...state, [code]: trackingState }));
}

/** Roda a rotina que acompanha o rastreio (o Worker chama a cada 30 min). */
async function runTracking(request: APIRequestContext) {
  const res = await request.get('/api/cron/correios-rastreio', {
    headers: { 'x-cron-secret': 'e2e_cron_secret_0123456789' },
  });
  expect(res.status()).toBe(200);
  return res.json() as Promise<{ checked: number; shipped: number; delivered: number; errors: number }>;
}

/** Pré-postagens que a loja mandou aos Correios simulados (e2e/mocks/correios.mjs). */
function correiosLog(): Array<{
  id?: string;
  codigoObjeto?: string;
  body?: Record<string, unknown>;
  cancelada?: string;
}> {
  const file = process.env.E2E_CORREIOS_LOG;
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l));
}

/**
 * Loja: separa o pedido, gera a etiqueta pelo contrato (com coleta, ou sem e
 * depois de cancelar uma), imprime e confirma o despacho com o código que a
 * etiqueta trouxe. Devolve o código de rastreio.
 */
async function dispatch(
  browser: Browser,
  orderId: string,
  service: string,
  opts: { cancelarAntes: boolean; confirmar: boolean },
) {
  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderId}`);
  await panel.getByRole('button', { name: 'Comecei a separar o pedido' }).click();
  await expect(panel.getByText('Pedido sendo separado')).toBeVisible();
  await expect(panel.getByText('Envio escolhido pelo cliente').locator('xpath=..')).toContainText(service);

  const code = panel.getByRole('textbox', { name: 'Código de rastreio' });
  const confirm = panel.getByRole('button', { name: 'Confirmar despacho' });
  // Sem etiqueta ainda, nada para confirmar.
  await expect(code).toHaveValue('');
  await expect(confirm).toBeDisabled();

  await panel.getByRole('button', { name: 'Gerar etiqueta e pedir coleta' }).click();
  await expect(panel.getByText('Coleta pedida: os Correios passam na loja para buscar.')).toBeVisible();
  let pre = (await readOrder(orderId)).delivery?.prePostagem;
  expect(pre).toMatchObject({ coleta: true });

  if (opts.cancelarAntes) {
    // Cancela e gera de novo, agora sem coleta (levar à agência).
    await panel.getByRole('button', { name: 'Cancelar esta etiqueta' }).click();
    await panel.getByRole('dialog').getByRole('button', { name: 'Cancelar etiqueta' }).click();
    await expect(panel.getByRole('button', { name: 'Gerar etiqueta e pedir coleta' })).toBeVisible();
    await expect(code).toHaveValue('');
    expect(correiosLog().some(e => e.cancelada === pre!.id)).toBe(true);
    await panel.getByRole('button', { name: /Só gerar a etiqueta/ }).click();
    await expect(panel.getByText('Sem coleta: leve o pacote a uma agência.')).toBeVisible();
    pre = (await readOrder(orderId)).delivery?.prePostagem;
    expect(pre).toMatchObject({ coleta: false });
  }

  // O código da etiqueta já entra no campo do despacho.
  await expect(code).toHaveValue(pre!.codigoObjeto!);
  const sent = correiosLog().find(e => e.id === pre!.id)?.body;
  expect(sent).toMatchObject({
    remetente: {
      cpfCnpj: '05338341000195',
      endereco: { cep: '89010100', logradouro: 'Rua da Fábrica', numero: '100', cidade: 'Blumenau', uf: 'SC' },
    },
    destinatario: { endereco: { cep: '01310100', cidade: 'São Paulo', uf: 'SP' } },
    solicitarColeta: opts.cancelarAntes ? 'N' : 'S',
    itensDeclaracaoConteudo: [{ conteudo: 'Jogo de Cama King Malha Cinza', quantidade: '1', valor: '399.90' }],
  });

  // Imprimir baixa o PDF da etiqueta (e abre numa aba nova; o navegador
  // sem tela do CI não mostra PDF, então confere a resposta no caminho).
  let label = { status: 0, type: '', start: '' };
  await panel.route(`**/api/painel/pedidos/${orderId}/etiqueta`, async route => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const body = await response.body();
    label = {
      status: response.status(),
      type: response.headers()['content-type'] ?? '',
      start: body.subarray(0, 5).toString(),
    };
    await route.fulfill({ response, body });
  });
  await panel.getByRole('button', { name: 'Imprimir etiqueta' }).click();
  await expect.poll(() => label.status).toBe(200);
  expect(label).toEqual({ status: 200, type: 'application/pdf', start: '%PDF-' });
  await expect(panel.getByText(/Não foi possível|Sem conexão|Os Correios recusaram/)).toHaveCount(0);
  for (const p of staff.pages()) if (p !== panel) await p.close();

  await expect(confirm).toBeEnabled();
  if (opts.confirmar) {
    await confirm.click();
    await panel.getByRole('button', { name: 'Já postei, confirmar' }).click();
    await expect.poll(async () => (await readOrder(orderId)).status).toBe('shipped');
  }
  await staff.close();
  return pre!.codigoObjeto!;
}

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('página do produto: frete e prazo do contrato dos Correios', async ({ page }) => {
  await page.goto(`/produtos/${KING_SET.id}`);
  await page.getByRole('textbox', { name: 'CEP para calcular o frete' }).fill('01310-100');
  await page.getByRole('button', { name: 'Calcular', exact: true }).click();
  const row = (label: string) => page.getByText(label, { exact: false }).locator('xpath=ancestor::div[2]').first();
  await expect(row('Correios PAC')).toContainText(reais(2190));
  await expect(row('Correios PAC')).toContainText('5 dias úteis');
  await expect(row('Correios SEDEX')).toContainText(reais(3127));
  await expect(row('Correios SEDEX')).toContainText('1 dia útil');
  // Com a data: "chega até sex., 14/11".
  await expect(row('Correios PAC')).toContainText(/chega até \S+ \d{2}\/\d{2}/);
});

test('rotina do rastreio só roda com o segredo', async ({ request }) => {
  expect((await request.get('/api/cron/correios-rastreio')).status()).toBe(401);
});

test('monitor: o servidor informa se consegue cotar pelo contrato', async ({ request }) => {
  // É o que a rotina correios-cws.yml confere no site publicado depois de cada deploy.
  const headers = { 'x-cron-secret': 'e2e_cron_secret_0123456789' };
  const checked = await (await request.get('/api/cron/health?correios=1', { headers })).json();
  expect(checked.correios).toMatchObject({
    configured: true,
    token: true,
    pacCents: 2190,
    sedexCents: 3127,
    etiqueta: [],
  });
  expect(checked.correios).toHaveProperty('rastreioAt');
  // O monitor de saúde (de 10 em 10 minutos) não passa o parâmetro e não consulta os Correios.
  const plain = await (await request.get('/api/cron/health', { headers })).json();
  expect(plain.ok).toBe(true);
  expect(plain.correios).toBeUndefined();
  expect((await request.get('/api/cron/health?correios=1')).status()).toBe(401);
});

const CASES = [
  { nome: 'PAC', email: 'pac@e2e.mikma', carrier: 'correios_pac', cents: 2190, dias: 5, adulterar: false },
  { nome: 'SEDEX', email: 'sedex@e2e.mikma', carrier: 'correios_sedex', cents: 3127, dias: 1, adulterar: true },
] as const;

for (const c of CASES) {
  test(`compra por ${c.nome}: frete do contrato, pagamento, despacho com rastreio e entrega`, async ({
    page,
    browser,
    baseURL,
    request,
  }) => {
    test.setTimeout(240_000);
    await emptyCart(c.email);
    await login(page, c.email, PASSWORD);
    await addToCart(page, KING_SET.id);
    const payPixButton = await goToPayment(page);

    await test.step('checkout mostra PAC e SEDEX com o preço do contrato', async () => {
      const options = page.getByRole('radiogroup', { name: 'Opção de entrega' });
      await expect(options.getByRole('radio', { name: /Correios PAC/ })).toContainText(reais(2190));
      await expect(options.getByRole('radio', { name: /Correios SEDEX/ })).toContainText(reais(3127));
      // A Jadlog segue vindo do Melhor Envio; São Paulo não tem retirada na loja.
      await expect(options.getByRole('radio', { name: /Jadlog Package/ })).toContainText(reais(2990));
      await expect(options.getByRole('radio', { name: /Retirar na loja/ })).toHaveCount(0);
      const chosen = options.getByRole('radio', { name: new RegExp(`Correios ${c.nome}`) });
      await chosen.click();
      await expect(chosen).toHaveAttribute('aria-checked', 'true');
      await expect(payPixButton).toContainText(reais(KING_SET.cents + c.cents));
    });

    if (c.adulterar) {
      // O navegador manda o frete por 1 centavo: o servidor recalcula e ignora.
      await page.route('**/api/payment/create-pix', async route => {
        const body = route.request().postDataJSON();
        body.shipping.priceCents = 1;
        await route.continue({ postData: JSON.stringify(body) });
      });
    }

    const { orderId, charge } = await payWithPix(page, payPixButton);

    await test.step('pedido guarda o serviço e o frete do contrato', async () => {
      expect(charge.amount, 'valor cobrado no PIX').toBe(KING_SET.cents + c.cents);
      const order = await readOrder(orderId);
      expect(order.selectedShipping).toMatchObject({ carrier: c.carrier, priceCents: c.cents, estimatedDays: c.dias });
      expect(order.delivery).toMatchObject({ carrier: c.carrier, priceCents: c.cents, realPriceCents: c.cents });
      // O custo real fica fora do pedido que o cliente lê.
      expect((await rawOrder(orderId)).delivery?.realPriceCents).toBeUndefined();
    });

    await test.step('pagamento confirmado', async () => {
      const paid = await payPix(baseURL!, charge.id, orderId, charge.amount);
      expect(paid.status).toBe(200);
      await expect(page.getByText('Pagamento confirmado').first()).toBeVisible();
      expect((await readOrder(orderId)).status).toBe('paid');
    });

    let code = '';
    if (!c.adulterar) {
      await test.step('loja gera a etiqueta com coleta; os Correios coletam e o pedido vira Enviado sozinho', async () => {
        code = await dispatch(browser, orderId, `Correios ${c.nome}`, { cancelarAntes: false, confirmar: false });
        // Etiqueta só emitida: a rotina não mexe no pedido.
        expect(await runTracking(request)).toMatchObject({ shipped: 0, errors: 0 });
        expect((await readOrder(orderId)).status).toBe('preparing');
        setTracking(code, 'postado');
        expect(await runTracking(request)).toMatchObject({ shipped: 1, errors: 0 });
        const order = await readOrder(orderId);
        expect(order.status).toBe('shipped');
        expect(order.delivery?.trackingCode).toBe(code);
        expect(order.delivery?.shippingCostCents).toBe(c.cents);
        expect(order.timeline?.some(t => t.status === 'shipped' && t.note === 'Recebido pelos Correios')).toBe(true);
      });

      await test.step('cliente acompanha o rastreio dos Correios; entregue, o pedido fecha sozinho', async () => {
        await page.goto(`/pedidos/${orderId}`);
        await expect(page.getByText(code).first()).toBeVisible();
        await expect(page.getByText('Objeto em transferência - por favor aguarde').first()).toBeVisible();
        await expect(page.getByText('Etiqueta emitida')).toHaveCount(0);
        await expect(page.getByText(/Previsão de entrega:/).first()).toBeVisible();
        setTracking(code, 'entregue');
        expect(await runTracking(request)).toMatchObject({ delivered: 1, errors: 0 });
        expect((await readOrder(orderId)).status).toBe('delivered');
        // Rodar de novo não mexe em nada.
        expect(await runTracking(request)).toMatchObject({ shipped: 0, delivered: 0, errors: 0 });
        // A rodada fica registrada para a checagem diária ver que a rotina está viva.
        const health = await (
          await request.get('/api/cron/health?correios=1', {
            headers: { 'x-cron-secret': 'e2e_cron_secret_0123456789' },
          })
        ).json();
        expect(Date.now() - Date.parse(health.correios.rastreioAt)).toBeLessThan(60_000);
      });
      return;
    }

    await test.step('loja troca a etiqueta, leva à agência e confirma o despacho no painel', async () => {
      code = await dispatch(browser, orderId, `Correios ${c.nome}`, { cancelarAntes: true, confirmar: true });
      const order = await readOrder(orderId);
      expect(order.delivery?.trackingCode).toBe(code);
      // O custo do envio entra no caixa de frete pelo valor do contrato.
      expect(order.delivery?.shippingCostCents).toBe(c.cents);
    });

    await test.step('cliente vê o rastreio e confirma que recebeu', async () => {
      await page.goto(`/pedidos/${orderId}`);
      await expect(page.getByText(code).first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Rastrear' }).first()).toHaveAttribute(
        'href',
        new RegExp(`rastreamento\\.correios\\.com\\.br.*${code}`),
      );
      await page.getByRole('button', { name: 'Já recebi meu pedido' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Já recebi' }).click();
      await expect.poll(async () => (await readOrder(orderId)).status).toBe('delivered');
    });
  });
}

test('pedido cancelado com etiqueta: a etiqueta é cancelada nos Correios', async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  const email = 'cancela@e2e.mikma';
  await emptyCart(email);
  await login(page, email, PASSWORD);
  await addToCart(page, KING_SET.id);
  const payPixButton = await goToPayment(page);
  await page
    .getByRole('radiogroup', { name: 'Opção de entrega' })
    .getByRole('radio', { name: /Correios PAC/ })
    .click();
  const { orderId, charge } = await payWithPix(page, payPixButton);
  expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);

  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderId}`);
  await panel.getByRole('button', { name: 'Comecei a separar o pedido' }).click();
  await panel.getByRole('button', { name: 'Gerar etiqueta e pedir coleta' }).click();
  await expect(panel.getByText('Coleta pedida: os Correios passam na loja para buscar.')).toBeVisible();
  const pre = (await readOrder(orderId)).delivery!.prePostagem!;

  // Nota de separação: com a etiqueta oficial, não imprime uma segunda
  // etiqueta caseira e explica o próximo passo.
  await panel.goto(`/painel/pedidos/${orderId}/etiqueta`);
  await expect(panel.getByText('Antes de despachar')).toBeVisible();
  await expect(panel.getByText(new RegExp(`etiqueta dos Correios \\(${pre.codigoObjeto}\\)`))).toBeVisible();
  await expect(panel.getByText(/recorte a caixa abaixo/)).toHaveCount(0);
  await expect(panel.getByText('Declaração de Conteúdo', { exact: true }).first()).toBeVisible();
  await panel.goto(`/painel/pedidos/${orderId}`);

  await panel.getByRole('button', { name: 'Cancelar este pedido' }).click();
  // Pago pela AbacatePay: a confirmação já diz que o dinheiro volta.
  await expect(panel.getByText(/Cancelar e estornar R\$/)).toBeVisible();
  await panel.getByRole('button', { name: 'Cancelar e estornar' }).click();
  await expect.poll(async () => (await readOrder(orderId)).status).toBe('cancelled');
  await expect.poll(async () => (await readOrder(orderId)).payment?.refundStatus).toBe('done');
  expect((await charges()).find(c => c.id === charge.id)?.status).toBe('REFUNDED');
  // A etiqueta é cancelada logo depois de o pedido virar cancelado.
  await expect.poll(() => correiosLog().some(e => e.cancelada === pre.id)).toBe(true);
  await expect(panel.getByText(/os Correios não cancelaram a etiqueta/)).toHaveCount(0);
  await staff.close();
});

test('pedido cancelado já com os Correios: o estoque volta só quando o pacote volta', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const email = 'cancela@e2e.mikma';
  await emptyCart(email);
  await login(page, email, PASSWORD);
  await addToCart(page, KING_SET.id);
  const payPixButton = await goToPayment(page);
  await page
    .getByRole('radiogroup', { name: 'Opção de entrega' })
    .getByRole('radio', { name: /Correios PAC/ })
    .click();
  const { orderId, charge } = await payWithPix(page, payPixButton);
  expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);
  await dispatch(browser, orderId, 'Correios PAC', { cancelarAntes: false, confirmar: true });
  const sku = (await readOrder(orderId)).items![0].sku;
  const shipped = await stockOf(sku);

  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderId}`);
  await panel.getByRole('button', { name: 'Cancelar este pedido' }).click();
  await expect(panel.getByText(/as peças voltam ao estoque quando você marcar/)).toBeVisible();
  await panel.getByRole('button', { name: 'Cancelar e estornar' }).click();
  await expect.poll(async () => (await readOrder(orderId)).status).toBe('cancelled');
  await expect.poll(async () => (await readOrder(orderId)).payment?.refundStatus).toBe('done');
  // O cliente, com o PIX ainda aberto, vê que o dinheiro volta (antes:
  // "o pagamento não foi identificado").
  await expect(page.getByText(/valor pago volta para você/).first()).toBeVisible();
  // Pacote na estrada: nada volta ao estoque ainda.
  expect((await readOrder(orderId)).restockPending).toBe(true);
  expect(await stockOf(sku)).toBe(shipped);

  // O pacote voltou: a equipe confere e devolve ao estoque, uma vez só.
  await panel.getByRole('button', { name: 'Pacote voltou: devolver ao estoque' }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Devolver ao estoque' }).click();
  await expect.poll(async () => (await readOrder(orderId)).restockPending).toBe(false);
  expect(await stockOf(sku)).toBe(shipped + 1);
  await expect(panel.getByRole('button', { name: 'Pacote voltou: devolver ao estoque' })).toHaveCount(0);
  await staff.close();
});

test('desistir da compra: o cliente pede pelo site, a loja cancela e devolve o dinheiro', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const user = (await db().collection('users').where('email', '==', 'cancela@e2e.mikma').limit(1).get()).docs[0];
  const charge = (
    await (await fetch(`${ABACATE}/__e2e/charge`, { method: 'POST', body: JSON.stringify({ amount: 42180 }) })).json()
  ).data;
  const item = {
    productId: 'p3',
    productName: 'Jogo de Cama King Malha Cinza',
    sku: 'p3_v1',
    variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
    quantity: 1,
    unitPrice: 39990,
  };
  const now = new Date().toISOString();
  // Pago e ainda na loja, direto no banco (a compra já é testada acima).
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'paid',
      customerName: 'Elisa Moura',
      customerEmail: 'cancela@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      shippingCents: 2190,
      delivery: { carrier: 'correios_pac', priceCents: 2190 },
      selectedShipping: { carrier: 'correios_pac' },
      payment: { method: 'pix', txId: charge.id, paidAt: now },
      createdAt: now,
      timeline: [{ status: 'paid', at: now }],
    });
  const before = await stockOf('p3_v1');

  // Cliente desiste pelo próprio pedido e vê a confirmação.
  await login(page, 'cancela@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  const changed = page.locator('section', { has: page.getByRole('heading', { name: 'Mudou de ideia?' }) });
  if (process.env.E2E_SHOTS) await changed.screenshot({ path: 'test-results/desistir-card.png' });
  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: 'test-results/desistir-confirmar.png' });
  await page.getByRole('dialog').getByRole('button', { name: 'Desistir da compra' }).click();
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toBeVisible();
  if (process.env.E2E_SHOTS) {
    await page
      .getByRole('status')
      .filter({ hasText: 'Você pediu para desistir' })
      .screenshot({ path: 'test-results/desistir-pedido.png' });
  }
  expect((await orderRef.get()).get('cancelRequest')).toEqual({ at: expect.any(String) });

  // Desistiu por engano: mantém o pedido; depois desiste de novo.
  await page.getByRole('button', { name: 'Desistiu por engano? Manter o pedido' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Manter o pedido' }).click();
  await expect(page.getByRole('button', { name: 'Desistir da compra' })).toBeVisible();
  expect((await orderRef.get()).get('cancelRequest')).toBeUndefined();
  await page.getByRole('button', { name: 'Desistir da compra' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Desistir da compra' }).click();
  await expect(page.getByText('Você pediu para desistir', { exact: true })).toBeVisible();

  // Equipe: aviso no topo do pedido, cancela e estorna dali mesmo.
  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderRef.id}`);
  const notice = panel.getByRole('alert').filter({ hasText: 'O cliente pediu para desistir da compra' });
  await expect(notice).toBeVisible();
  if (process.env.E2E_SHOTS) await notice.screenshot({ path: 'test-results/desistir-painel.png' });
  await notice.getByRole('button', { name: 'Cancelar e estornar' }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Cancelar e estornar' }).click();
  await expect.poll(async () => (await readOrder(orderRef.id)).status).toBe('cancelled');
  await expect.poll(async () => (await readOrder(orderRef.id)).payment?.refundStatus).toBe('done');
  const notes = ((await readOrder(orderRef.id)).timeline ?? []).map(e => e.note);
  expect(notes).toContain('Cancelado a pedido do cliente');
  expect(await stockOf('p3_v1')).toBe(before + 1);
  await staff.close();

  // O cliente vê que foi cancelado a pedido dele.
  await expect(page.getByText('Cancelado a seu pedido').first()).toBeVisible();
});

test('lote: etiquetas do dia geradas de uma vez e impressas num PDF só', async ({ page, browser, baseURL }) => {
  test.setTimeout(300_000);
  const email = 'lote@e2e.mikma';
  await login(page, email, PASSWORD);
  const orderIds: string[] = [];
  for (const service of ['PAC', 'SEDEX']) {
    await emptyCart(email);
    await addToCart(page, KING_SET.id);
    const payPixButton = await goToPayment(page);
    await page
      .getByRole('radiogroup', { name: 'Opção de entrega' })
      .getByRole('radio', { name: new RegExp(`Correios ${service}`) })
      .click();
    const { orderId, charge } = await payWithPix(page, payPixButton);
    expect((await payPix(baseURL!, charge.id, orderId, charge.amount)).status).toBe(200);
    orderIds.push(orderId);
  }

  const { staff, panel } = await staffPanel(browser);
  for (const id of orderIds) {
    await panel.goto(`/painel/pedidos/${id}`);
    await panel.getByRole('button', { name: 'Comecei a separar o pedido' }).click();
    await expect(panel.getByText('Pedido sendo separado')).toBeVisible();
  }

  await panel.goto('/painel/pedidos');
  const bar = panel.getByRole('region', { name: 'Etiquetas dos Correios' });
  await expect(bar).toContainText('sem etiqueta');
  await bar.getByRole('button', { name: /^Gerar \d+ etiquetas? e pedir coleta$/ }).click();
  await expect(bar.getByRole('status')).toContainText('e coleta pedida aos Correios');
  const pres = await Promise.all(orderIds.map(async id => (await readOrder(id)).delivery?.prePostagem));
  expect(pres.every(p => p?.codigoObjeto && p.coleta)).toBe(true);
  const sent = correiosLog().filter(e => pres.some(p => p?.id === e.id));
  expect(sent.map(e => e.body?.codigoServico).sort()).toEqual(['03220', '03298']);

  let label = { status: 0, type: '' };
  await panel.route('**/api/painel/etiquetas?pedidos=*', async route => {
    const response = await route.fetch();
    label = { status: response.status(), type: response.headers()['content-type'] ?? '' };
    expect(new URL(route.request().url()).searchParams.get('pedidos')?.split(',')).toEqual(
      expect.arrayContaining(orderIds),
    );
    await route.fulfill({ response });
  });
  await expect(bar).toContainText('todos com etiqueta');
  await bar.getByRole('button', { name: /^Imprimir \d+ etiquetas?$/ }).click();
  await expect.poll(() => label.status).toBe(200);
  expect(label.type).toBe('application/pdf');
  await staff.close();
});

test('troca: o cliente pede pelo pedido, a loja aprova e gera o código dos Correios, o pacote volta', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  // Pedido entregue, direto no banco (a compra já é testada acima).
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [
        {
          productId: 'p3',
          productName: 'Jogo de Cama King Malha Cinza',
          sku: 'p3_v1',
          variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
          quantity: 1,
          unitPrice: 39990,
        },
      ],
      address: user.get('address'),
      totalCents: 42180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: new Date().toISOString() },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
    });

  // Cliente pede a troca no próprio pedido.
  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  const requestButton = page.getByRole('button', { name: /Pedir troca ou devolução/ });
  await expect(requestButton).toContainText('com as peças sem lavar e sem usar');
  await requestButton.click();
  const form = page.getByRole('region', { name: 'Pedir troca ou devolução' });
  await form.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(form.getByRole('alert')).toContainText('Escolha o motivo');
  await expect(form.getByLabel('Quantidade de Jogo de Cama King Malha Cinza, King · Malha · Cinza')).toBeVisible();
  await form.getByRole('radio', { name: 'Não coube no colchão' }).click();
  await expect(form.getByRole('link', { name: 'guia de tamanhos' })).toBeVisible();
  if (process.env.E2E_SHOTS) await form.screenshot({ path: 'test-results/troca-form.png' });
  await form.getByRole('textbox').fill('O tamanho king ficou grande, quero o queen.');
  await form.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(form.getByRole('alert')).toContainText('não foram lavadas nem usadas');
  // Uma foto anexada (PNG 2x2): o navegador regrava em JPEG e sobe para a pasta do cliente.
  await form.getByLabel('Adicionar fotos').setInputFiles({
    name: 'costura.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(form.getByRole('img', { name: 'Foto 1' })).toBeVisible();
  await form.getByRole('checkbox', { name: 'As peças não foram lavadas nem usadas.' }).check();
  // Peça nova: a mesma por padrão; o cliente vê o frete do novo envio antes de pedir.
  await expect(form.getByLabel(/Peça nova no lugar de/)).toBeVisible();
  await expect(form.getByText('Você paga por PIX')).toBeVisible({ timeout: 20_000 });
  if (process.env.E2E_SHOTS) await form.screenshot({ path: 'test-results/troca-peca-nova.png' });
  await form.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByText('Recebemos seu pedido. A loja responde em até 1 dia útil.')).toBeVisible();
  const ret = (await db().collection('returns').where('orderId', '==', orderRef.id).get()).docs[0];
  expect(ret.get('novos')).toEqual([expect.objectContaining({ sku: 'p3_v1', no: 'p3_v1', quantity: 1 })]);
  expect(ret.get('saldoCents')).toBeGreaterThan(0);
  expect(ret.get('saldoCents')).toBe(ret.get('freteCents'));
  expect(ret.get('fotos')).toEqual([expect.stringMatching(new RegExp(`^returns/${user.id}/\\d+_0\\.jpg$`))]);
  expect(ret.data()).toMatchObject({
    status: 'solicitada',
    type: 'troca',
    devolverPor: 'correios',
    semUsoConfirmado: true,
    createdBy: 'cliente',
    userId: user.id,
    items: [{ sku: 'p3_v1', quantity: 1 }],
  });

  // Loja aprova e gera o código de devolução.
  const { staff, panel } = await staffPanel(browser);
  await panel.goto('/painel/trocas');
  await expect(panel.getByRole('list', { name: 'Fotos enviadas pelo cliente' }).getByRole('img')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Aprovar' }).first().click();
  // Aprovada: nasce o pedido da peça nova, esperando o PIX do frete e travado até as peças voltarem.
  await expect.poll(async () => (await ret.ref.get()).get('reenvioOrderId')).toBeTruthy();
  const newId = (await ret.ref.get()).get('reenvioOrderId') as string;
  const newOrder = await readOrder(newId);
  expect(newOrder).toMatchObject({
    status: 'pending_payment',
    totalCents: ret.get('saldoCents'),
    userId: user.id,
    troca: { returnId: ret.id, aguardandoPecas: true },
  });
  await panel.getByRole('button', { name: 'Gerar código de devolução (Correios)' }).click();
  await expect(panel.getByText('Código de devolução dos Correios')).toBeVisible();
  const reverse = (await ret.ref.get()).get('reversa') as { id: string; codigoObjeto: string; validade: string };
  expect(reverse.codigoObjeto).toMatch(/^LR\d{9}BR$/);
  const sent = correiosLog().find(e => e.id === reverse.id)?.body;
  expect(sent).toMatchObject({
    codigoServico: '03301',
    logisticaReversa: 'S',
    remetente: { cpfCnpj: '93541134780', email: 'devolve@e2e.mikma', endereco: { cep: '01310100' } },
    destinatario: { cpfCnpj: '05338341000195', endereco: { cep: '89010100' } },
    itensDeclaracaoConteudo: [{ conteudo: 'Jogo de Cama King Malha Cinza', quantidade: '1', valor: '399.90' }],
  });

  // O cliente vê o código no pedido, na hora.
  await expect(page.getByText(reverse.codigoObjeto)).toBeVisible();
  await expect(page.getByText(/Leve o pacote a qualquer agência dos Correios até/)).toBeVisible();

  // Página da troca: código em destaque, prazo e como enviar.
  await page.getByRole('link', { name: 'Ver código e como enviar' }).click();
  await expect(page).toHaveURL(new RegExp(`/pedidos/${orderRef.id}/troca$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Leve o pacote aos Correios' })).toBeVisible();
  const code = page.getByRole('region', { name: 'Código de postagem' });
  await expect(code.getByText(reverse.codigoObjeto)).toBeVisible();
  await expect(code.getByRole('button', { name: 'Copiar código' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Como enviar' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Etapas da troca' })).toContainText('Aprovada');
  if (process.env.E2E_SHOTS) await page.screenshot({ path: 'test-results/troca-codigo.png', fullPage: true });

  // O cliente posta e o pacote chega na loja: a rotina do rastreio avisa.
  setTracking(reverse.codigoObjeto, 'entregue');
  expect(await runTracking(request)).toMatchObject({ returned: 1, errors: 0 });
  await expect(panel.getByText(/O pacote chegou na loja em/)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Chegou na loja' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rastreio da devolução' })).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: 'test-results/troca-chegou.png', fullPage: true });
  await page.getByRole('link', { name: /Pedido #/ }).click();
  await expect(page.getByText('As peças chegaram na loja. Estamos conferindo e já te avisamos.')).toBeVisible();
  await staff.close();
});

test('troca de pedido da Uber: o cliente escolhe entregar na loja e a equipe marca o recebimento', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [
        {
          productId: 'p3',
          productName: 'Jogo de Cama King Malha Cinza',
          sku: 'p3_v1',
          variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
          quantity: 1,
          unitPrice: 39990,
        },
      ],
      address: user.get('address'),
      totalCents: 41490,
      delivery: { carrier: 'uber_direct', priceCents: 1500, deliveredAt: new Date().toISOString() },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
    });

  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await page.getByRole('button', { name: /Pedir troca ou devolução/ }).click();
  const form = page.getByRole('region', { name: 'Pedir troca ou devolução' });
  // Chegou pela Uber: volta pela Uber, ou o cliente entrega na loja. Correios não aparece.
  await expect(form.getByRole('radio', { name: /Buscamos na sua casa/ })).toHaveAttribute('aria-checked', 'true');
  await expect(form.getByRole('radio', { name: /Pelos Correios/ })).toHaveCount(0);
  await form.getByRole('radio', { name: /Entrego na loja/ }).click();
  await expect(form.getByText('Aprovado, é só levar as peças na loja.')).toBeVisible();
  await form.getByRole('radio', { name: 'Ficou folgado' }).click();
  await form.getByRole('checkbox', { name: 'As peças não foram lavadas nem usadas.' }).check();
  // Espera o valor da peça nova (frete do novo envio) antes de enviar.
  await expect(form.getByText('Você paga por PIX')).toBeVisible({ timeout: 20_000 });
  if (process.env.E2E_SHOTS) await form.screenshot({ path: 'test-results/troca-loja-form.png' });
  await form.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByText('Recebemos seu pedido. A loja responde em até 1 dia útil.')).toBeVisible();
  const ret = (await db().collection('returns').where('orderId', '==', orderRef.id).get()).docs[0];
  expect(ret.get('devolverPor')).toBe('loja');

  const { staff, panel } = await staffPanel(browser);
  await panel.goto('/painel/trocas');
  const card = panel.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await expect(card.getByRole('radio', { name: 'Cliente entrega na loja' })).toHaveAttribute('aria-checked', 'true');
  await card.getByRole('button', { name: 'Aprovar' }).click();
  await expect(card.getByRole('button', { name: 'Gerar código de devolução (Correios)' })).toHaveCount(0);

  // O cliente vê onde entregar.
  await page.getByRole('link', { name: 'Acompanhar troca' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Leve as peças na loja' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Onde entregar' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Etapas da troca' }).getByRole('listitem')).toHaveCount(4);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: 'test-results/troca-loja.png', fullPage: true });

  await card.getByRole('button', { name: 'Recebi as peças na loja' }).click();
  await expect(card.getByText(/Peças recebidas em/)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Chegou na loja' })).toBeVisible();

  // Conferiu e concluiu: o pedido da peça nova é liberado para envio.
  const newId = (await ret.ref.get()).get('reenvioOrderId') as string;
  expect((await readOrder(newId)).troca).toMatchObject({ aguardandoPecas: true });
  await card.getByRole('button', { name: 'Concluir e repor estoque' }).click();
  await card.page().getByRole('button', { name: 'Sim, concluir' }).click();
  await expect.poll(async () => (await readOrder(newId)).troca?.aguardandoPecas).toBe(false);

  // Falta pagar: o cartão não manda enviar. Se o prazo passa, a loja cria outro pedido.
  await expect(card.getByText('Só falta o cliente pagar para você enviar a peça nova.')).toBeVisible();
  await expect(card.getByText(/Ainda não pagou\. Pode pagar até/)).toBeVisible();
  await db().collection('orders').doc(newId).update({ status: 'cancelled' });
  await expect(page.getByText('O prazo para pagar a peça nova acabou.')).toBeVisible();
  await card.getByRole('button', { name: 'Criar o pedido de novo' }).click();
  await expect.poll(async () => (await ret.ref.get()).get('reenvioOrderId')).not.toBe(newId);
  await expect(card.getByText(/Ainda não pagou/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pagar por PIX' })).toBeVisible();
  await staff.close();
});

test('devolução: a equipe confere as peças e o dinheiro volta pela AbacatePay', async ({ browser }) => {
  test.setTimeout(150_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const charge = (
    await (await fetch(`${ABACATE}/__e2e/charge`, { method: 'POST', body: JSON.stringify({ amount: 42180 }) })).json()
  ).data;
  const item = {
    productId: 'p3',
    productName: 'Jogo de Cama King Malha Cinza',
    sku: 'p3_v1',
    variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
    quantity: 1,
    unitPrice: 39990,
  };
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: new Date().toISOString() },
      payment: { method: 'pix', txId: charge.id, paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
      timeline: [],
    });
  const retRef = await db()
    .collection('returns')
    .add({
      orderId: orderRef.id,
      userId: user.id,
      customerName: 'Gabriela Torres',
      type: 'devolucao',
      reason: 'Desisti da compra',
      items: [item],
      devolverPor: 'loja',
      status: 'aprovada',
      restocked: false,
      createdAt: new Date().toISOString(),
      createdBy: 'cliente',
    });

  const { staff, panel } = await staffPanel(browser);
  await panel.goto('/painel/trocas');
  const card = panel.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await expect(card.getByText('ao concluir, o dinheiro volta para o cliente')).toBeVisible();
  // Sem conferir, não há estorno.
  expect((await orderRef.get()).get('payment.refundStatus')).toBeUndefined();
  await card.getByRole('button', { name: 'Concluir e repor estoque' }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Concluir e devolver o dinheiro' }).click();
  await expect(card.getByText('Dinheiro devolvido ao cliente')).toBeVisible();
  await expect(card.getByText(/Estorno pela AbacatePay/)).toBeVisible();
  await expect(card.getByText(/R\$\s?421,80/)).toBeVisible();
  expect((await orderRef.get()).get('payment.refundStatus')).toBe('done');
  expect((await retRef.get()).get('estorno')).toMatchObject({ status: 'feito', cents: 42180, via: 'abacatepay' });
  expect(((await charges()) as Array<{ id: string; status: string }>).find(c => c.id === charge.id)?.status).toBe(
    'REFUNDED',
  );
  await staff.close();
});

test('devolução de parte do pedido: a AbacatePay manda PIX no CPF do cliente', async ({ browser }) => {
  test.setTimeout(150_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const charge = (
    await (await fetch(`${ABACATE}/__e2e/charge`, { method: 'POST', body: JSON.stringify({ amount: 82170 }) })).json()
  ).data;
  const item = (sku: string, unitPrice: number) => ({
    productId: 'p3',
    productName: `Jogo ${sku}`,
    sku,
    variant: { id: sku.split('_')[1], size: 'king', fabric: 'Malha', colorName: 'Cinza' },
    quantity: 1,
    unitPrice,
  });
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item('p3_v1', 39990), item('p3_v2', 39990)],
      address: user.get('address'),
      totalCents: 82170,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: new Date().toISOString() },
      payment: { method: 'pix', txId: charge.id, paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
      timeline: [],
    });
  const retRef = await db()
    .collection('returns')
    .add({
      orderId: orderRef.id,
      userId: user.id,
      customerName: 'Gabriela Torres',
      type: 'devolucao',
      reason: 'Desisti da compra',
      items: [item('p3_v1', 39990)],
      devolverPor: 'loja',
      status: 'aprovada',
      restocked: false,
      createdAt: new Date().toISOString(),
      createdBy: 'cliente',
    });

  const { staff, panel } = await staffPanel(browser);
  await panel.goto('/painel/trocas');
  const card = panel.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await card.getByRole('button', { name: 'Concluir e repor estoque' }).click();
  await panel.getByRole('dialog').getByRole('button', { name: 'Concluir e devolver o dinheiro' }).click();
  await expect(card.getByText(/PIX no CPF do cliente, pela AbacatePay/)).toBeVisible();
  await expect(card.getByText(/R\$\s?399,90/).first()).toBeVisible();
  // O pedido mostra quanto voltou, como e quando.
  await panel.goto(`/painel/pedidos/${orderRef.id}`);
  const refundedMoney = panel.getByRole('region', { name: 'Dinheiro devolvido ao cliente' });
  await expect(refundedMoney.getByText('PIX no CPF do cliente', { exact: false })).toBeVisible();
  await expect(refundedMoney.getByText(/Total devolvido/)).toBeVisible();
  if (process.env.E2E_SHOTS) await refundedMoney.screenshot({ path: 'test-results/dinheiro-devolvido.png' });
  const refund = (await retRef.get()).get('estorno');
  expect(refund).toMatchObject({ status: 'feito', cents: 39990, via: 'pix' });
  const pix = ((await charges()) as unknown as Array<{ id: string; pixKey?: string; amount: number }>).find(
    c => c.id === refund.transferId,
  );
  // R$ 0,80 da taxa do PIX de saída somados: o cliente recebe os R$ 399,90 cheios.
  expect(pix).toMatchObject({ pixKey: '93541134780', amount: 40070 });
  // O pagamento original não foi estornado inteiro.
  expect((await charges()).find(c => c.id === charge.id)?.status).toBe('PAID');
  await staff.close();

  // Concluída a devolução, o cliente ainda pode pedir troca de outra peça do
  // pedido, só da que não voltou (a mesma peça não gera um segundo estorno).
  const customer = await browser.newContext();
  await prepare(customer);
  const page = await customer.newPage();
  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await page.getByRole('button', { name: 'Pedir troca de outra peça' }).click();
  const pieces = page.getByRole('group', { name: 'Quais peças?' });
  await expect(pieces.getByText('Jogo p3_v2')).toBeVisible();
  await expect(pieces.getByText('Jogo p3_v1')).toHaveCount(0);
  await customer.close();
});

test('fronha trocada: o painel e a nota de separação mostram qual fronha embalar', async ({ browser }) => {
  test.setTimeout(120_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'paid',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [
        {
          productId: 'p3',
          productName: 'Jogo de Cama King Malha Cinza',
          sku: 'p3_v1',
          variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
          quantity: 1,
          unitPrice: 39990,
          swapSku: 'p4_v1',
          swapQtyPerUnit: 1,
          note: 'Fronha trocada: Fronhas Azul',
        },
      ],
      address: user.get('address'),
      totalCents: 42180,
      delivery: { carrier: 'correios_pac', priceCents: 2190 },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
      timeline: [],
    });
  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderRef.id}`);
  const swap = panel.getByText('Trocar a fronha do jogo por').first().locator('..');
  await expect(swap).toContainText('2 fronhas · Fronha Avulsa Malha Azul');
  await expect(swap).toContainText('SKU: p4_v1');
  if (process.env.E2E_SHOTS) await swap.locator('..').screenshot({ path: 'test-results/fronha-trocada.png' });
  await panel.goto(`/painel/pedidos/${orderRef.id}/etiqueta`);
  await expect(panel.getByText('Trocar a fronha do jogo por').first()).toBeVisible();
  await expect(panel.getByText('SKU: p4_v1').first()).toBeVisible();
  // CPF que não carrega: a folha avisa, em vez de sair calada sem ele.
  const noCpf = panel.getByText(/O CPF do cliente não carregou/);
  await expect(noCpf).toHaveCount(0);
  await panel.route('**/api/painel/clientes/*/pii', route => route.abort());
  await panel.reload();
  await expect(noCpf).toBeVisible();
  await expect(panel.getByText('Gabriela Torres').first()).toBeVisible();
  await staff.close();
});

test('troca registrada pelo painel em pedido da Uber volta pela Uber, e dá para mudar o caminho', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [
        {
          productId: 'p3',
          productName: 'Jogo de Cama King Malha Cinza',
          sku: 'p3_v1',
          variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
          quantity: 1,
          unitPrice: 39990,
        },
      ],
      address: user.get('address'),
      totalCents: 41490,
      delivery: { carrier: 'uber_direct', priceCents: 1500, deliveredAt: new Date().toISOString() },
      selectedShipping: { carrier: 'uber_direct' },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
      timeline: [],
    });
  const { staff, panel } = await staffPanel(browser);
  await panel.goto(`/painel/pedidos/${orderRef.id}`);
  await panel.getByRole('button', { name: /Registrar troca ou devolução/ }).click();
  const modal = panel.getByRole('dialog');
  await modal.getByRole('button', { name: 'Devolução' }).click();
  await modal.getByRole('checkbox').first().check();
  await expect(modal.getByRole('radio', { name: 'Uber busca no cliente' })).toHaveAttribute('aria-checked', 'true');
  await modal.getByRole('textbox').fill('Cliente desistiu, combinado por telefone.');
  await modal.getByRole('button', { name: 'Registrar' }).click();
  await expect
    .poll(async () =>
      (await db().collection('returns').where('orderId', '==', orderRef.id).get()).docs[0]?.get('devolverPor'),
    )
    .toBe('uber');

  await panel.goto('/painel/trocas');
  const card = panel.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await card.getByRole('radio', { name: 'Cliente entrega na loja' }).click();
  await expect
    .poll(async () =>
      (await db().collection('returns').where('orderId', '==', orderRef.id).get()).docs[0]?.get('devolverPor'),
    )
    .toBe('loja');
  await staff.close();
});

test('recusa exige motivo e o cliente vê o motivo', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const item = {
    productId: 'p3',
    productName: 'Jogo de Cama King Malha Cinza',
    sku: 'p3_v1',
    variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
    quantity: 1,
    unitPrice: 39990,
  };
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      delivery: { carrier: 'correios_pac', priceCents: 2190, deliveredAt: new Date().toISOString() },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
    });
  const retRef = await db()
    .collection('returns')
    .add({
      orderId: orderRef.id,
      userId: user.id,
      customerName: 'Gabriela Torres',
      type: 'devolucao',
      reason: 'Desisti da compra',
      items: [item],
      devolverPor: 'correios',
      status: 'solicitada',
      restocked: false,
      createdAt: new Date().toISOString(),
      createdBy: 'cliente',
    });

  const { staff, panel } = await staffPanel(browser);
  await panel.goto('/painel/trocas');
  const card = panel.locator('div.border', { hasText: `Pedido #${orderRef.id.slice(-8).toUpperCase()}` }).first();
  await card.getByRole('button', { name: 'Recusar' }).click();
  const form = card.getByRole('group', { name: 'Recusar troca' });
  await form.getByRole('button', { name: 'Confirmar recusa' }).click();
  await expect(form.getByRole('alert')).toContainText('Escolha o motivo');
  await form.getByRole('radio', { name: 'Peças lavadas ou com sinais de uso' }).click();
  await form.getByRole('textbox').fill('As fronhas chegaram com cheiro de amaciante.');
  await form.getByRole('button', { name: 'Confirmar recusa' }).click();
  await expect(card.getByText(/Motivo da recusa:/)).toBeVisible();
  await expect
    .poll(async () => (await retRef.get()).get('motivoRecusa'))
    .toBe('Peças lavadas ou com sinais de uso. As fronhas chegaram com cheiro de amaciante.');
  expect((await retRef.get()).get('status')).toBe('recusada');

  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await expect(page.getByText(/Não foi aprovado. Motivo: Peças lavadas ou com sinais de uso/)).toBeVisible();
  await staff.close();
});

test('troca recusada depois de 7 dias: o cliente ainda pede por defeito', async ({ page }) => {
  test.setTimeout(120_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const item = {
    productId: 'p3',
    productName: 'Jogo de Cama King Malha Cinza',
    sku: 'p3_v1',
    variant: { id: 'v1', size: 'king', fabric: 'Malha', colorName: 'Cinza' },
    quantity: 1,
    unitPrice: 39990,
  };
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: user.id,
      status: 'delivered',
      customerName: 'Gabriela Torres',
      customerEmail: 'devolve@e2e.mikma',
      items: [item],
      address: user.get('address'),
      totalCents: 42180,
      delivery: {
        carrier: 'correios_pac',
        priceCents: 2190,
        deliveredAt: new Date(Date.now() - 20 * 86_400_000).toISOString(),
      },
      payment: { method: 'pix', txId: 't', paidAt: new Date().toISOString() },
      createdAt: new Date().toISOString(),
    });
  await db()
    .collection('returns')
    .add({
      orderId: orderRef.id,
      userId: user.id,
      type: 'troca',
      reason: 'Primeiro pedido, sem foto.',
      items: [item],
      status: 'recusada',
      restocked: false,
      createdAt: new Date(Date.now() - 86_400_000).toISOString(),
      createdBy: 'cliente',
    });

  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto(`/pedidos/${orderRef.id}`);
  await expect(page.getByText('Não foi aprovado. Se tiver dúvida, fale com a loja.')).toBeVisible();
  await page.getByRole('button', { name: 'Fazer uma nova solicitação' }).click();
  const form = page.getByRole('region', { name: 'Pedir troca ou devolução' });
  // Entregue há 20 dias: troca e devolução só até 7, então só sobra defeito.
  await expect(form.getByRole('radio', { name: 'Devolver' })).toHaveCount(0);
  await expect(form.getByRole('checkbox')).toHaveCount(0);
  await expect(form.getByRole('heading', { name: 'Problema com o produto' })).toBeVisible();
  await form.getByRole('radio', { name: 'Costura aberta ou furo' }).click();
  await form.getByRole('textbox').fill('Mando foto da costura aberta pelo WhatsApp.');
  await form.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(page.getByText('Recebemos seu pedido. A loja responde em até 1 dia útil.')).toBeVisible();
  const docs = (await db().collection('returns').where('orderId', '==', orderRef.id).get()).docs;
  expect(docs.map(d => d.get('status')).sort()).toEqual(['recusada', 'solicitada']);
  expect(docs.find(d => d.get('status') === 'solicitada')?.get('defeito')).toBe(true);
  await expect(page.getByText('Troca por defeito', { exact: true })).toBeVisible();
});

test('Correios fora do ar: o Melhor Envio cobre PAC e SEDEX e a venda acontece', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const email = 'sem-correios@e2e.mikma';
  await emptyCart(email);
  await login(page, email, PASSWORD);
  await addToCart(page, KING_SET.id);
  const payPixButton = await goToPayment(page);

  const options = page.getByRole('radiogroup', { name: 'Opção de entrega' });
  const pac = options.getByRole('radio', { name: /Correios PAC/ });
  await expect(pac).toContainText(reais(2750));
  await expect(options.getByRole('radio', { name: /Correios SEDEX/ })).toContainText(reais(4180));
  await pac.click();
  await expect(pac).toHaveAttribute('aria-checked', 'true');

  const { orderId, charge } = await payWithPix(page, payPixButton);
  expect(charge.amount, 'valor cobrado no PIX').toBe(KING_SET.cents + 2750);
  const order = await readOrder(orderId);
  expect(order.selectedShipping).toMatchObject({ carrier: 'correios_pac', priceCents: 2750, estimatedDays: 7 });

  const paid = await payPix(baseURL!, charge.id, orderId, charge.amount);
  expect(paid.status).toBe(200);
  await expect(page.getByText('Pagamento confirmado').first()).toBeVisible();
});

test('cartão: o pedido leva o serviço e o frete do contrato', async ({ page }) => {
  test.setTimeout(180_000);
  const email = 'cartao@e2e.mikma';
  await emptyCart(email);
  await login(page, email, PASSWORD);
  await addToCart(page, KING_SET.id);
  await goToPayment(page);

  const sedex = page
    .getByRole('radiogroup', { name: 'Opção de entrega' })
    .getByRole('radio', { name: /Correios SEDEX/ });
  await expect(sedex).toContainText(reais(3127));
  await sedex.click();
  await expect(sedex).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: /Cartão de crédito/ }).click();
  const payCard = page.getByRole('button', { name: /Pagar .* com cartão/ }).first();
  await expect(payCard).toBeVisible();

  // Sem cartão no próprio site nos testes: a loja manda para a página de
  // pagamento da AbacatePay (simulada aqui por uma página em branco). A
  // resposta do servidor é lida no caminho: depois de sair da página o
  // navegador não guarda mais o corpo dela.
  await page.route('https://abacatepay.example/**', route =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<p>pagamento</p>' }),
  );
  let created: { status: number; orderId?: string } = { status: 0 };
  await page.route('**/api/payment/create-checkout', async route => {
    const response = await route.fetch();
    created = { status: response.status(), ...(await response.json().catch(() => ({}))) };
    await route.fulfill({ response });
  });
  await payCard.click();
  await page.waitForURL(/abacatepay\.example/);
  expect(created.status, 'resposta do servidor ao criar o pagamento').toBe(200);
  const orderId = created.orderId!;

  const order = await readOrder(orderId);
  expect(order.selectedShipping).toMatchObject({ carrier: 'correios_sedex', priceCents: 3127, estimatedDays: 1 });
  expect(order.delivery).toMatchObject({ carrier: 'correios_sedex', priceCents: 3127, realPriceCents: 3127 });
  expect(order.shippingCents).toBe(3127);
  // Produto mais frete; a taxa do cartão, quando repassada, entra por cima.
  expect(order.totalCents).toBeGreaterThanOrEqual(KING_SET.cents + 3127);
});
