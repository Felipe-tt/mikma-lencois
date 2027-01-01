import { test, expect } from '@playwright/test';

import { db } from './db';
import { login, prepare, staffLogin } from './helpers';

const REVIEW = 'ped_e2e_avaliacao_p3';
const REPLY = 'Obrigada, Joana! Lave do avesso, que a cor dura mais.';

test('a loja responde a avaliação e a resposta aparece na página do produto', async ({ context, page, browser }) => {
  test.setTimeout(120_000);
  await db().collection('reviews').doc(REVIEW).set({
    productId: 'p3',
    orderId: 'ped_e2e_avaliacao',
    userId: 'uid-e2e-joana',
    userName: 'Joana P.',
    rating: 4,
    comment: 'Macio, chegou rápido.',
    createdAt: new Date().toISOString(),
  });
  try {
    await prepare(context);
    await staffLogin(page, 'vendedor@e2e.mikma', 'senha-e2e-123');
    await page.goto('/painel/avaliacoes');
    const review = page.getByRole('listitem').filter({ hasText: 'Macio, chegou rápido.' });
    await expect(review.getByRole('link', { name: 'Jogo de Cama King Malha Cinza' })).toBeVisible();
    await review.getByRole('button', { name: 'Responder' }).click();
    const field = review.getByRole('textbox', { name: 'Resposta para Joana P.' });
    await expect(field).toBeFocused();
    await field.fill(REPLY);
    await review.getByRole('button', { name: 'Publicar resposta' }).click();
    await expect(page.getByText('Resposta publicada na página do produto.')).toBeVisible();
    await expect(review.getByRole('button', { name: 'Mudar resposta' })).toBeFocused();

    // Quem não entrou vê a resposta, sem nada do pedido nem de quem escreveu.
    const visitor = await browser.newContext();
    await prepare(visitor);
    const shop = await visitor.newPage();
    await shop.goto('/produtos/p3');
    const shown = shop.locator('#avaliacoes').getByRole('listitem').filter({ hasText: 'Joana P.' });
    await expect(shown).toContainText('Resposta da Mikma');
    await expect(shown).toContainText(REPLY);
    expect(await shop.content()).not.toContain('uid-e2e-joana');
    await visitor.close();

    await review.getByRole('button', { name: 'Mudar resposta' }).click();
    await review.getByRole('button', { name: 'Apagar resposta' }).click();
    // Pergunta antes: sair da pergunta deixa a resposta no ar.
    const ask = page.getByRole('dialog', { name: 'Apagar a resposta?' });
    await ask.getByRole('button', { name: 'Voltar' }).click();
    await expect(ask).toBeHidden();
    expect((await db().collection('reviews').doc(REVIEW).get()).get('reply')).toBeTruthy();
    await review.getByRole('button', { name: 'Apagar resposta' }).click();
    await ask.getByRole('button', { name: 'Apagar resposta' }).click();
    await expect(page.getByText('Resposta apagada.')).toBeVisible();
    await expect(review.getByText(REPLY)).toHaveCount(0);
  } finally {
    await db().collection('reviews').doc(REVIEW).delete();
  }
});

test('o cliente muda a própria avaliação e a página do produto mostra a nova', async ({ context, page }) => {
  const client = (await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get()).docs[0];
  const review = db().collection('reviews').doc('ped_e2e_mudar_p4');
  await review.set({
    productId: 'p4',
    orderId: 'ped_e2e_mudar',
    userId: client.id,
    userName: 'Maria S.',
    rating: 2,
    comment: 'Veio com um fio puxado.',
    createdAt: new Date().toISOString(),
  });
  try {
    await prepare(context);
    await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
    await page.goto('/produtos/p4');
    await page.getByRole('button', { name: 'Mudar minha avaliação' }).click();
    // Abre com o que ela tinha escrito, no foco da nota de antes.
    await expect(page.getByRole('radio', { name: '2 estrelas' })).toBeFocused();
    const comment = page.getByRole('textbox', { name: /Comentário/ });
    await expect(comment).toHaveValue('Veio com um fio puxado.');
    await page.getByRole('radio', { name: '5 estrelas' }).click();
    await comment.fill('Trocaram na hora, ficou ótimo.');
    await page.getByRole('button', { name: 'Salvar mudanças' }).click();
    await expect(page.getByText('Pronto, sua avaliação foi atualizada.')).toBeVisible();
    const shown = page.locator('#avaliacoes').getByRole('listitem').filter({ hasText: 'Trocaram na hora' });
    await expect(shown).toContainText('editada');
    expect((await review.get()).data()).toMatchObject({ rating: 5, userId: client.id });
    await expect(page.getByRole('complementary', { name: 'Resumo das avaliações' })).toContainText('5,0');

    await page.reload();
    await expect(shown).toBeVisible();
    await expect(page.getByText('Veio com um fio puxado.')).toHaveCount(0);
  } finally {
    await review.delete();
  }
});

test('produto que saiu do site não ganha "Avaliar" no pedido entregue', async ({ context, page }) => {
  test.setTimeout(90_000);
  const user = (await db().collection('users').where('email', '==', 'devolve@e2e.mikma').limit(1).get()).docs[0];
  const now = new Date().toISOString();
  const hidden = db().collection('products').doc('e2e_fora_do_site');
  const order = db().collection('orders').doc('ped_e2e_fora_do_site');
  const item = {
    sku: 'p4_v1',
    variant: { id: 'v1', size: 'queen', fabric: 'Malha', colorName: 'Azul' },
    quantity: 1,
    unitPrice: 12990,
  };
  await hidden.set({ name: 'Lençol Fora do Site', active: false, price: 12990 });
  await order.set({
    userId: user.id,
    status: 'delivered',
    customerName: 'Gabriela Torres',
    customerEmail: 'devolve@e2e.mikma',
    items: [
      { ...item, productId: hidden.id, productName: 'Lençol Fora do Site' },
      { ...item, productId: 'p4', productName: 'Fronha Avulsa Malha Azul' },
    ],
    address: user.get('address'),
    totalCents: 25980,
    delivery: { carrier: 'correios_pac', priceCents: 0, deliveredAt: now },
    payment: { method: 'pix', txId: 'pix_fora_do_site', paidAt: now },
    createdAt: now,
    timeline: [],
  });
  try {
    await prepare(context);
    await login(page, 'devolve@e2e.mikma', 'senha-e2e-123');
    await page.goto(`/pedidos/${order.id}`);
    // Sobrou um só para avaliar.
    await expect(page.getByRole('link', { name: 'Avaliar o produto' })).toHaveAttribute('href', '/produtos/p4#avaliar');
    await page.goto('/conta/pedidos');
    await expect(page.getByRole('link', { name: 'Avaliar Fronha Avulsa Malha Azul' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Avaliar Lençol Fora do Site' })).toHaveCount(0);
  } finally {
    await Promise.all([order.delete(), hidden.delete()]);
  }
});
