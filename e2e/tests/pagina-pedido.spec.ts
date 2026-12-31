import { expect, test } from '@playwright/test';
import { Timestamp } from 'firebase-admin/firestore';

import { db } from './db';
import { login, prepare } from './helpers';

// Página do pedido em cada situação, com pedidos gravados direto no emulador.
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

async function saveOrder(id: string, status: string, delivery: Record<string, unknown> = {}) {
  const user = await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get();
  await db()
    .collection('orders')
    .doc(id)
    .set({
      userId: user.docs[0].id,
      customerName: 'Maria Souza',
      customerEmail: 'cliente@e2e.mikma',
      status,
      totalCents: 22190,
      shippingCents: 3200,
      items: [
        {
          productId: 'p1',
          productName: 'Lençol Casal Malha Branco',
          sku: 'p1_v1',
          unitPrice: 18990,
          image: '/hero-mikma.jpg',
          quantity: 1,
          variant: { id: 'v1', size: 'casal', fabric: 'Malha', color: '#F5F1EA', colorName: 'Branco' },
        },
      ],
      createdAt: ago(72),
      updatedAt: ago(1),
      payment: { method: 'pix', txId: `tx-${id}`, ...(status === 'cancelled' ? {} : { paidAt: ago(71) }) },
      delivery: { carrier: 'correios_pac', priceCents: 3200, estimatedDays: 5, ...delivery },
      address: {
        cep: '89010000',
        street: 'Rua XV de Novembro',
        number: '100',
        neighborhood: 'Centro',
        city: 'Blumenau',
        state: 'SC',
      },
      timeline: [{ status: 'created', at: ago(72) }],
    });
}

const IDS = [
  'e2e-pagina-enviado',
  'e2e-pagina-entregue',
  'e2e-pagina-cancelado',
  'e2e-pagina-pago',
  'e2e-pagina-atrasado',
  'e2e-pagina-tardio',
  'e2e-pagina-devolvido',
];
test.afterAll(async () => {
  await Promise.all(IDS.map(id => db().collection('orders').doc(id).delete()));
});

test('rastreio sem resposta: a caminho mostra a previsão, entregue e cancelado não mostram erro', async ({
  page,
  context,
}) => {
  await prepare(context);
  // Transportadora fora do ar.
  await page.route('**/api/tracking/**', r => r.fulfill({ status: 404, json: { error: 'Código não encontrado.' } }));
  await saveOrder(IDS[0], 'shipped', { trackingCode: 'AA123456789BR', dispatchedAt: ago(20) });
  await saveOrder(IDS[1], 'delivered', { trackingCode: 'AA123456789BR', dispatchedAt: ago(60), deliveredAt: ago(5) });
  await saveOrder(IDS[2], 'cancelled');
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');

  await page.goto(`/pedidos/${IDS[0]}`);
  await expect(page.getByText('Previsão de entrega:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();

  await page.goto(`/pedidos/${IDS[1]}`);
  await expect(page.getByText('O pedido já foi entregue.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0);

  await page.goto(`/pedidos/${IDS[2]}`);
  await expect(page.getByText('Este pedido foi cancelado')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rastreamento' })).toHaveCount(0);

  // Computador: entrega e ajuda ao lado, até a borda do conteúdo.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/pedidos/${IDS[0]}`);
  const side = page.getByRole('complementary', { name: 'Resumo do pedido' });
  await expect(side).toBeVisible();
  const right = await side.evaluate(el => {
    const box = el.parentElement!;
    return (
      box.getBoundingClientRect().right -
      parseFloat(getComputedStyle(box).paddingRight) -
      el.getBoundingClientRect().right
    );
  });
  expect(Math.abs(right)).toBeLessThan(2);
});

test('previsão de entrega aparece com as datas como o servidor grava, e avisa o atraso', async ({ page, context }) => {
  await prepare(context);
  await saveOrder('e2e-pagina-pago', 'paid');
  await saveOrder('e2e-pagina-atrasado', 'paid');
  const paid = (id: string, hours: number) =>
    db()
      .collection('orders')
      .doc(id)
      .update({ 'payment.paidAt': Timestamp.fromMillis(Date.now() - hours * HOUR) });
  await paid('e2e-pagina-pago', 1);
  await paid('e2e-pagina-atrasado', 60 * 24);
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await page.goto('/pedidos/e2e-pagina-pago');
  await expect(page.getByText(/Previsão de entrega/).first()).toBeVisible();
  await page.goto('/pedidos/e2e-pagina-atrasado');
  await expect(page.getByText(/A previsão era até/).first()).toBeVisible();
});

test('pedido cancelado e pago depois: a página não nega a cobrança', async ({ page }) => {
  const id = 'e2e-pagina-tardio';
  await saveOrder(id, 'cancelled');
  await db().doc(`orders/${id}`).update({ 'payment.lateCaptureTxId': 'tx-tardio', 'payment.refundStatus': 'pending' });
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await page.goto(`/pedidos/${id}`);
  await expect(page.getByText('Este pedido foi cancelado')).toBeVisible();
  await expect(page.getByText(/O reembolso de R\$\s221,90 será feito/)).toBeVisible();
  await expect(page.getByText('Nenhuma cobrança foi feita.')).toHaveCount(0);
});

test('pedido aberto com o dinheiro já devolvido: a página diz e não oferece desistir', async ({ page }) => {
  const id = 'e2e-pagina-devolvido';
  await saveOrder(id, 'paid');
  await db().doc(`orders/${id}`).update({ 'payment.refundStatus': 'done', 'payment.refundedAt': Timestamp.now() });
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await page.goto(`/pedidos/${id}`);
  await expect(page.getByText('O pagamento deste pedido foi devolvido')).toBeVisible();
  await expect(page.getByText('Mudou de ideia?')).toHaveCount(0);
});
