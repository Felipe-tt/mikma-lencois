import { test, expect } from '@playwright/test';

import { db, stockOf } from './db';
import { prepare, staffLogin } from './helpers';

// Os testes seguem um depois do outro com as mesmas peças (o primeiro cria).
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ context }) => {
  await prepare(context);
});

let created: string[] = [];

// Começa sempre do estoque do seed (5 peças, nenhuma etiqueta): a segunda
// tentativa do grupo (retries no CI) ou --repeat-each partia do que a
// anterior deixou e o primeiro teste achava 10 peças em vez de 7.
test.beforeAll(async () => {
  const pecas = await db().collection('pecas').where('sku', '==', 'm1_v1').get();
  await Promise.all([...pecas.docs.map(d => d.ref.delete()), db().collection('pecas').doc('WRNG0001').delete()]);
  await db()
    .collection('inventory')
    .doc('m1_v1')
    .set({
      sku: 'm1_v1',
      productId: 'm1',
      variant: { id: 'v1', size: 'solteiro', fabric: 'Malha', color: '#FFFFFF' },
      quantity: 5,
      reserved: 0,
      lowStockThreshold: 0,
      history: [],
    });
});

async function codesOf(sku: string, status: string): Promise<string[]> {
  const snap = await db().collection('pecas').where('sku', '==', sku).where('status', '==', status).get();
  return snap.docs.map(d => d.id);
}

test('painel: etiqueta peças novas, bipa a saída no balcão e desfaz', async ({ page }) => {
  await staffLogin(page, 'equipe4@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/estoque');
  await page.getByRole('link', { name: 'Etiquetas e leitor' }).click();
  await page.waitForURL(/\/painel\/estoque\/pecas$/);

  // Entrada: 2 peças novas somam no estoque e já saem desenhadas para imprimir.
  await page.getByRole('tab', { name: 'Etiquetar' }).click();
  await page.getByRole('button', { name: 'Escolher a peça' }).click();
  await page.getByLabel('Procurar pelo nome').fill('teste a');
  await page
    .getByRole('dialog', { name: 'Qual peça?' })
    .getByRole('button', { name: /Lençol Solteiro Malha Teste A/ })
    .click();
  await page.getByLabel('Quantas etiquetas').fill('2');
  await page.getByRole('button', { name: 'Gerar 2 etiquetas' }).click();
  await expect(page.getByText('2 peças entraram no estoque')).toBeVisible();
  await expect(page.getByRole('img', { name: /^Etiqueta [0-9A-Z]{4}-[0-9A-Z]{4}$/ })).toHaveCount(2);
  expect(await stockOf('m1_v1')).toBe(7);
  created = await codesOf('m1_v1', 'estoque');
  expect(created).toHaveLength(2);

  // Estoque antigo: só etiqueta o que ainda não tem (7 na loja, 2 com etiqueta).
  await page.getByRole('button', { name: 'Etiquetar outras peças' }).click();
  // A mesma peça continua escolhida para a próxima leva.
  await page.getByText('Não, já estavam na loja').click();
  await page.getByLabel('Quantas etiquetas').fill('6');
  await page.getByRole('button', { name: 'Gerar 6 etiquetas' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Só 5 peças desta variação ainda sem etiqueta.' }),
  ).toBeVisible();

  // Saída: código digitado (sem câmera no teste), repetido não entra duas vezes.
  await page.getByRole('tab', { name: 'Saída' }).click();
  const field = page.getByLabel('Código da etiqueta');
  await field.fill(`${created[0].slice(0, 4)}-${created[0].slice(4).toLowerCase()}`);
  await field.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Lençol Solteiro Malha Teste A' })).toBeVisible();
  await page.getByRole('button', { name: 'Dar baixa em 1 peça' }).click();
  await expect(page.getByText('Pronto! 1 peça saiu do estoque.')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(6);
  expect(await codesOf('m1_v1', 'saida')).toEqual([created[0]]);

  // A mesma etiqueta de novo: avisa que já saiu e não entra na lista.
  await field.fill(`MKP:${created[0]}`);
  await field.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'já saiu do estoque' })).toBeVisible();

  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText('Desfeito. As peças voltaram ao estoque.')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(7);
  expect((await codesOf('m1_v1', 'estoque')).sort()).toEqual([...created].sort());
});

test('painel: confere as peças do pacote do pedido e devolve se o pedido volta', async ({ page }) => {
  await staffLogin(page, 'equipe4@e2e.mikma', 'senha-e2e-123');
  const now = new Date().toISOString();
  // Dono de verdade: a tela do pedido busca os dados do cliente.
  const owner = (await db().collection('users').where('email', '==', 'equipe4@e2e.mikma').limit(1).get()).docs[0].id;
  const item = {
    productId: 'm1',
    productName: 'Lençol Solteiro Malha Teste A',
    sku: 'm1_v1',
    variant: { id: 'v1', size: 'solteiro', fabric: 'Malha', colorName: 'Branco' },
    quantity: 1,
    unitPrice: 9990,
  };
  const orderRef = await db()
    .collection('orders')
    .add({
      userId: owner,
      status: 'paid',
      customerName: 'Equipe 4',
      customerEmail: 'equipe4@e2e.mikma',
      items: [item],
      address: {
        cep: '89010000',
        street: 'Rua XV de Novembro',
        number: '100',
        neighborhood: 'Centro',
        city: 'Blumenau',
        state: 'SC',
      },
      totalCents: 9990,
      shippingCents: 0,
      delivery: { carrier: 'retirada', priceCents: 0 },
      selectedShipping: { carrier: 'retirada' },
      payment: { method: 'pix', paidAt: now },
      createdAt: now,
      timeline: [{ status: 'paid', at: now }],
    });
  // Etiqueta de outra peça, que não é deste pedido.
  await db()
    .collection('pecas')
    .doc('WRNG0001')
    .set({
      codigo: 'WRNG0001',
      sku: 'x9_v1',
      productId: 'x9',
      produto: 'Fronha Teste',
      variacao: 'Azul',
      status: 'estoque',
      entrada: { em: now, por: 'Equipe', lote: 'TESTE000', existente: true },
    });
  const stock = await stockOf('m1_v1');

  await page.goto(`/painel/pedidos/${orderRef.id}`);
  await page.getByRole('button', { name: 'Bipar peças do pacote' }).click();
  const field = page.getByLabel('Código da etiqueta');
  await field.fill('WRNG-0001');
  await field.press('Enter');
  await expect(
    page.getByRole('status').filter({ hasText: 'Peça errada: este pedido não tem Fronha Teste (Azul).' }),
  ).toBeVisible();
  await field.fill(created[0]);
  await field.press('Enter');
  await expect(page.getByText('Pacote conferido: todas as peças certas.')).toBeVisible();
  expect((await db().collection('pecas').doc(created[0]).get()).get('status')).toBe('pedido');
  expect(await stockOf('m1_v1')).toBe(stock); // já saiu do número no pagamento

  // Cancelado com o pacote na estrada e de volta à loja: a peça volta ao estoque.
  await orderRef.update({ status: 'cancelled', restockPending: true });
  await page.reload();
  await page.getByRole('button', { name: 'Pacote voltou: devolver ao estoque' }).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect.poll(async () => (await db().collection('pecas').doc(created[0]).get()).get('status')).toBe('estoque');
  expect(await stockOf('m1_v1')).toBe(stock + 1);
});

test('painel: inventário acha a peça que sumiu, dá baixa e devolve quando aparece', async ({ page }) => {
  await staffLogin(page, 'equipe4@e2e.mikma', 'senha-e2e-123');
  const stock = await stockOf('m1_v1');
  await page.goto('/painel/estoque/pecas');
  await page.getByRole('tab', { name: 'Conferir' }).click();
  await page.getByRole('radio', { name: 'Uma peça só' }).click();
  await page.getByLabel('Procurar pelo nome').fill('teste a');
  await page
    .getByRole('dialog', { name: 'Qual peça vai conferir?' })
    .getByRole('button', { name: /Lençol Solteiro Malha Teste A/ })
    .click();
  await expect(page.getByLabel('Procurar pelo nome')).toHaveCount(0);
  const field = page.getByLabel('Código da etiqueta');
  await field.fill(created[0]);
  await field.press('Enter');
  await expect(page.getByText('etiqueta bipada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Terminei, conferir' }).click();

  await expect(page.getByRole('heading', { name: 'Não apareceu: 1 peça' })).toBeVisible();
  await expect(page.getByText(`${created[1].slice(0, 4)}-${created[1].slice(4)}`)).toBeVisible();
  await expect(page.getByText(`${stock - 2} sem etiqueta`)).toBeVisible();
  await page.getByRole('button', { name: 'Dar baixa na peça perdida' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Dar baixa' }).click();
  await expect(page.getByText('1 peça saiu como perdida.')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(stock - 1);
  expect((await db().collection('pecas').doc(created[1]).get()).get('saida.motivo')).toBe('perdida');

  // A peça aparece: bipa de novo e volta ao estoque.
  await page.getByRole('button', { name: 'Continuar bipando' }).click();
  await field.fill(created[1]);
  await field.press('Enter');
  await page.getByRole('button', { name: 'Terminei, conferir' }).click();
  await expect(page.getByRole('heading', { name: 'Apareceu: 1 peça' })).toBeVisible();
  await page.getByRole('button', { name: 'Voltar ao estoque' }).click();
  await expect(page.getByText('1 peça voltou ao estoque.')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(stock);

  // Atalho para etiquetar o que falta, já com a variação e a quantidade.
  await page.getByRole('button', { name: 'Etiquetar', exact: true }).click();
  await expect(page.getByRole('button', { name: `Gerar ${stock - 2} etiquetas` })).toBeVisible();
  await expect(page.getByRole('radio', { name: /já estavam na loja/ })).toBeChecked();
});
