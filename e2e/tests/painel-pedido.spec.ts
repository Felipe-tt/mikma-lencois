import { test, expect } from '@playwright/test';

import { db } from './db';
import { login, prepare, staffLogin } from './helpers';

const VARIANT = { id: 'v1', size: 'casal', fabric: 'Malha', color: '#F5F1EA', colorName: 'Branco' };
const DAY = 86_400_000;

/** Pedido só deste teste, já no fim: não reserva estoque nem entra na fila de separar. */
function order(id: string, extra: Record<string, unknown>) {
  const at = new Date(Date.now() - 9 * DAY).toISOString();
  return {
    id,
    userId: 'uid-e2e-painel-pedido',
    customerName: 'Marlene Souza',
    items: [
      { productId: 'p1', productName: 'Lençol Casal', sku: 'p1_v1', variant: VARIANT, quantity: 1, unitPrice: 18990 },
    ],
    address: {
      cep: '89010000',
      street: 'Rua das Palmeiras',
      number: '120',
      neighborhood: 'Centro',
      city: 'Blumenau',
      state: 'SC',
    },
    totalCents: 18990,
    delivery: { carrier: 'correios_pac', priceCents: 0 },
    timeline: [{ status: 'created', at }],
    createdAt: at,
    updatedAt: at,
    ...extra,
  };
}

test('painel: pedido cancelado e pedido entregue dizem o que falta, sem título vazio nem espera à toa', async ({
  context,
  page,
}) => {
  const paidAt = new Date(Date.now() - 8 * DAY).toISOString();
  const canceled = db().collection('orders').doc('ord_e2epainelcancelado1');
  const delivered = db().collection('orders').doc('ord_e2epainelentregue01');
  await canceled.set(
    order(canceled.id, {
      status: 'cancelled',
      payment: { method: 'pix', txId: 'pix_e2e_painel_1', paidAt, refundStatus: 'pending' },
    }),
  );
  await delivered.set(
    order(delivered.id, {
      status: 'delivered',
      payment: { method: 'pix', txId: 'pix_e2e_painel_2', paidAt },
      delivery: {
        carrier: 'correios_pac',
        priceCents: 0,
        trackingCode: 'AA123456785BR',
        dispatchedAt: paidAt,
        deliveredAt: new Date(Date.now() - 2 * DAY).toISOString(),
      },
    }),
  );
  try {
    await prepare(context);
    await staffLogin(page, 'vendedor@e2e.mikma', 'senha-e2e-123');

    await page.goto(`/painel/pedidos/${canceled.id}`);
    await expect(page.getByText('Pago, falta devolver')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Outras ações' })).toHaveCount(0);

    // A transportadora não acha mais o código: num pedido entregue não há o que esperar.
    await page.route('**/api/tracking/**', route =>
      route.fulfill({ status: 404, json: { error: 'Código não encontrado. Pode levar até 24h após a postagem.' } }),
    );
    await page.goto(`/painel/pedidos/${delivered.id}`);
    await expect(page.getByRole('heading', { name: 'Onde o pacote está' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Registrar troca ou devolução' })).toBeVisible();
    await expect(page.getByText('Pode levar até 24h')).toHaveCount(0);
  } finally {
    await Promise.all([canceled.delete(), delivered.delete()]);
  }
});

test('cliente: retirada na loja não fala em caminhão, e o cancelado sem reembolso tem como falar com a loja', async ({
  context,
  page,
}) => {
  const client = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const paidAt = new Date(Date.now() - 8 * DAY).toISOString();
  const payment = { method: 'pix', txId: 'pix_e2e_cliente', paidAt };
  const pickup = db().collection('orders').doc('ord_e2eclienteretirada1');
  const canceled = db().collection('orders').doc('ord_e2eclientecancelad1');
  const delivery = { carrier: 'pickup', priceCents: 0 };
  await pickup.set(order(pickup.id, { userId: client.id, status: 'delivered', payment, delivery }));
  await canceled.set(
    order(canceled.id, { userId: client.id, status: 'cancelled', payment: { ...payment, refundStatus: 'pending' } }),
  );
  try {
    await prepare(context);
    await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');

    await page.goto(`/pedidos/${pickup.id}`);
    const steps = page.getByRole('list', { name: 'Andamento do pedido' });
    await expect(steps.getByRole('listitem')).toHaveText([
      'Pedido feito',
      'Pagamento confirmado',
      'Em preparo',
      'Retirado',
    ]);

    await page.goto(`/pedidos/${canceled.id}`);
    const help = page.getByRole('link', { name: 'Falar com a loja no WhatsApp' });
    await expect(help).toHaveAttribute('href', /cancelado.*reembolso/);
  } finally {
    await Promise.all([pickup.delete(), canceled.delete()]);
  }
});

test('retirada na loja: a equipe avisa que está pronto e o cliente vê no pedido', async ({ browser }) => {
  const client = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const pickup = db().collection('orders').doc('ord_e2epainelretirada01');
  await pickup.set(
    order(pickup.id, {
      userId: client.id,
      status: 'preparing',
      payment: { method: 'pix', txId: 'pix_e2e_retirada', paidAt: new Date(Date.now() - DAY).toISOString() },
      delivery: { carrier: 'pickup', priceCents: 0 },
      selectedShipping: { carrier: 'pickup', label: 'Retirar na loja', priceCents: 0 },
    }),
  );
  const staff = await browser.newContext();
  const customer = await browser.newContext();
  try {
    await Promise.all([prepare(staff), prepare(customer)]);
    const panel = await staff.newPage();
    await staffLogin(panel, 'vendedor@e2e.mikma', 'senha-e2e-123');
    await panel.goto(`/painel/pedidos/${pickup.id}`);
    await panel.getByRole('button', { name: 'Avisar que está pronto' }).click();
    // Sem e-mail nos testes: a equipe fica sabendo e o pedido segue pronto.
    const notice = panel.getByRole('alertdialog').filter({ hasText: 'O e-mail não saiu.' });
    await expect(notice).toBeVisible();
    await notice.getByRole('button').last().click();
    await expect(panel.getByText('Pronto, esperando o cliente')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Cliente retirou' })).toBeVisible();

    const page = await customer.newPage();
    await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
    await page.goto(`/pedidos/${pickup.id}`);
    const step = page.getByRole('list', { name: 'Andamento do pedido' }).locator('[aria-current="step"]');
    await expect(step).toHaveText('Pronto para retirar');
    await expect(page.getByText('Seu pedido está pronto.')).toBeVisible();
  } finally {
    await Promise.all([staff.close(), customer.close(), pickup.delete()]);
  }
});

test('painel: a busca acha o nome sem acento e, se for de outra aba, oferece procurar em todos', async ({
  context,
  page,
}) => {
  const now = new Date().toISOString();
  const sent = db().collection('orders').doc('ord_e2epainelbusca0001');
  await sent.set(
    order(sent.id, {
      customerName: 'Antônia Conceição',
      status: 'delivered',
      createdAt: now,
      payment: { method: 'pix', txId: 'pix_e2e_painel_3', paidAt: now },
    }),
  );
  try {
    await prepare(context);
    await staffLogin(page, 'vendedor@e2e.mikma', 'senha-e2e-123');
    await page.goto('/painel/pedidos?status=cancelled');
    await page.getByPlaceholder('Nome do cliente ou nº do pedido').fill('antonia conceicao');
    await expect(page.getByText('Nenhum pedido nesta aba')).toBeVisible();
    await page.getByRole('button', { name: 'Procurar em todos os pedidos' }).click();
    await expect(page.getByText('Antônia Conceição').filter({ visible: true }).first()).toBeVisible();
  } finally {
    await sent.delete();
  }
});
