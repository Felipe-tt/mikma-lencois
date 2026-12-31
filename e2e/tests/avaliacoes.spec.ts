import { test, expect } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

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
    await expect(page.getByText('Resposta apagada.')).toBeVisible();
    await expect(review.getByText(REPLY)).toHaveCount(0);
  } finally {
    await db().collection('reviews').doc(REVIEW).delete();
  }
});
