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
