import { test, expect } from '@playwright/test';
import { FieldValue } from 'firebase-admin/firestore';

import { db, stockOf } from './db';
import { prepare, staffLogin } from './helpers';

/** O que outra pessoa fez no meio do caminho não pode sumir ao salvar daqui. */
test.beforeEach(async ({ context, page }) => {
  await prepare(context);
  await staffLogin(page, 'equipe7@e2e.mikma', 'senha-e2e-123');
});

test('contagem: a venda do balcão feita no meio dela não volta para o estoque', async ({ page }) => {
  test.setTimeout(90_000);
  const sku = db().collection('inventory').doc('p1_v1');
  const move = (type: 'in' | 'out', reason: string) =>
    sku.update({
      quantity: FieldValue.increment(type === 'out' ? -1 : 1),
      history: FieldValue.arrayUnion({ type, quantity: 1, reason, date: new Date().toISOString(), by: 'Outra pessoa' }),
    });
  const before = await stockOf('p1_v1');
  await page.goto('/painel/estoque');
  await page.getByRole('button', { name: /contagem/i }).click();
  const name = (await db().collection('products').doc('p1').get()).get('name') as string;
  const field = page.getByLabel(new RegExp(`Quantidade em mãos de ${name}`)).first();
  // Peça de pedido pago ainda está na prateleira: quem conta na mão conta junto.
  const paid = await db().collection('orders').where('status', 'in', ['paid', 'preparing']).get();
  const sold = paid.docs
    .flatMap(d => (d.get('items') ?? []) as Array<{ sku: string; quantity: number }>)
    .reduce((sum, i) => sum + (i.sku === 'p1_v1' ? i.quantity : 0), 0);
  // Conta uma peça a mais do que o sistema tinha.
  await field.fill(String(before + sold + 1));
  await move('out', 'Venda presencial (loja física)');
  await expect(page.getByText(`Antes: ${before - 1}`)).toBeVisible();
  await page.getByRole('button', { name: /Salvar contagem/ }).click();
  await expect(page.getByText(/Contagem salva, 1 item atualizado/)).toBeVisible();
  // Contou +1, saiu 1: fica como estava. Antes a vendida voltava.
  expect(await stockOf('p1_v1')).toBe(before);
});

test('editar produto: avisa que outra pessoa mudou antes de salvar por cima', async ({ page }) => {
  test.setTimeout(90_000);
  const product = db().collection('products').doc('p2');
  const before = (await product.get()).data()!;
  try {
    await page.goto('/painel/produtos/p2');
    const name = page.getByLabel(/Nome/).first();
    await expect(name).toHaveValue(before.name as string);
    // Outra pessoa esconde o produto enquanto a tela está aberta.
    await product.update({ active: false, updatedAt: FieldValue.serverTimestamp() });
    const save = page.getByRole('button', { name: 'Salvar alterações' });
    await save.click();
    const warning = page.getByRole('dialog', { name: 'Este produto mudou depois que você abriu.' });
    await expect(warning).toBeVisible();
    await warning.getByRole('button', { name: 'Voltar' }).click();
    expect((await product.get()).get('active')).toBe(false);
    await expect(save).toBeEnabled();

    // Reaberto, traz a mudança e salva sem perguntar.
    await page.reload();
    await expect(name).toHaveValue(before.name as string);
    await save.click();
    await expect(page).toHaveURL(/\/painel\/produtos$/);
    expect((await product.get()).get('active')).toBe(false);
  } finally {
    await product.set(before);
  }
});

test('painel sem internet: a venda solta a tela e avisa que ficou guardada', async ({ page, context }) => {
  test.setTimeout(90_000);
  const coupon = db().collection('coupons').doc('SEMSINALE2E');
  await coupon.set({ code: 'SEMSINALE2E', type: 'percent', value: 5, minOrderCents: 0, usedCount: 0, active: true });
  try {
    await page.goto('/painel/cupons');
    const row = page.locator('li, div.border', { hasText: 'SEMSINALE2E' }).last();
    await expect(row).toBeVisible();
    await context.setOffline(true);
    await expect(page.getByText(/Sem internet\. Venda e estoque ficam guardados neste aparelho/)).toBeVisible();
    await page
      .getByRole('button', { name: /SEMSINALE2E/ })
      .or(row.getByRole('switch'))
      .first()
      .click();
    await expect(page.getByText(/Sem sinal agora\. Ficou guardado neste aparelho/)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText(/Sem internet\. Venda e estoque/)).toHaveCount(0);
    await expect.poll(async () => (await coupon.get()).get('active'), { timeout: 40_000 }).toBe(false);
  } finally {
    await context.setOffline(false);
    await coupon.delete();
  }
});
