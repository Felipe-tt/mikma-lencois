import { test, expect, type Page } from '@playwright/test';

import { db, emptyCart } from './db';
import { addToCart, login, prepare } from './helpers';

const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'}/v1/projects/demo-mikma/databases/(default)/documents`;

/** Lê o carrinho direto no Firestore com a sessão de quem abriu o link (as regras valem). */
async function readCart(idToken: string, uid: string) {
  return (await fetch(`${FIRESTORE}/carts/${uid}`, { headers: { Authorization: `Bearer ${idToken}` } })).status;
}

/** Quadro "Montar junto" do carrinho, com o link ligado. */
const panel = (page: Page) => page.getByRole('region', { name: 'Montar junto' });

/** Cria o link no carrinho e devolve o caminho /montar/<token>. */
async function createLink(page: Page) {
  const create = page.getByRole('button', { name: 'Criar link' });
  // O carrinho chega depois da primeira pintura e troca o quadro: o que foi
  // aberto antes some. Espera os itens e tenta de novo se o botão sumir.
  await page.getByRole('link', { name: 'Finalizar compra' }).first().waitFor();
  await expect(async () => {
    if (!(await create.isVisible())) {
      await page.getByRole('button', { name: 'Montar junto com alguém' }).click({ timeout: 3_000 });
    }
    await create.click({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  const href = await panel(page).getByRole('link', { name: 'WhatsApp' }).getAttribute('href');
  return new URL(decodeURIComponent(href!).match(/https?:\/\/\S+\/montar\/[\w-]+/)![0]).pathname;
}

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('montar junto: quem abre o link vê o carrinho, e o link trocado corta quem tinha o antigo', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await emptyCart('junto@e2e.mikma');
  await login(page, 'junto@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p1');
  await page.goto('/carrinho');
  const path = await createLink(page);
  const uid = (await db().collection('sharedCarts').doc(path.split('/').pop()!).get()).get('uid') as string;

  // A amiga abre o link em outro aparelho, sem conta, e vê o carrinho ao vivo.
  const other = await browser.newContext();
  await prepare(other);
  const friend = await other.newPage();
  // Sem sinal na hora de entrar: oferece tentar de novo, não "link desligado".
  await friend.route('**/api/cart/shared/**', r => r.abort());
  await friend.goto(path);
  await expect(friend.getByRole('heading', { name: 'Não deu para abrir agora' })).toBeVisible();
  await friend.unroute('**/api/cart/shared/**');
  await friend.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(friend.getByText('Júlia te chamou pra montar o pedido junto')).toBeVisible();
  await friend.getByPlaceholder('Seu nome').fill('Rita');
  await friend.getByRole('button', { name: 'Entrar no carrinho' }).click();
  await expect(friend.getByText('Carrinho de Júlia').filter({ visible: true }).first()).toBeVisible();
  await expect(friend.getByText('Lençol Casal Malha Branco').filter({ visible: true }).first()).toBeVisible();
  const session = await friend.evaluate(() => localStorage.getItem('mikma-guest-token'));
  expect(session).toBeTruthy();
  expect(await readCart(session!, uid)).toBe(200);

  // O dono desliga e cria outro link. Ela guardou o uid, mas não lê mais o
  // carrinho (nem o token novo que está nele).
  await panel(page).getByRole('button', { name: 'desligar link' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Criar link' })).toBeFocused();
  const newOrder = await createLink(page);
  expect(newOrder).not.toBe(path);
  expect(await readCart(session!, uid)).toBe(403);
  await friend.reload();
  await expect(friend.getByText(/expirou|desligado/i).first()).toBeVisible();
  await other.close();
});

test('montar junto: a fronha que a amiga troca aparece para o dono, que também troca', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await emptyCart('junto@e2e.mikma');
  await login(page, 'junto@e2e.mikma', 'senha-e2e-123');
  await addToCart(page, 'p3');
  await page.goto('/carrinho');
  const path = await createLink(page);

  const other = await browser.newContext();
  await prepare(other);
  const friend = await other.newPage();
  await friend.goto(path);
  await friend.getByPlaceholder('Seu nome').fill('Rita');
  await friend.getByRole('button', { name: 'Entrar no carrinho' }).click();
  await friend.getByRole('button', { name: 'Trocar a estampa' }).filter({ visible: true }).first().click();
  await friend.getByRole('radio', { name: 'Azul' }).click();
  await expect(
    friend.getByRole('button', { name: 'Trocar a estampa (Azul)' }).filter({ visible: true }).first(),
  ).toBeVisible();
  await other.close();

  // O dono vê a fronha escolhida pela amiga na linha do jogo...
  const chosen = page.getByRole('button', { name: 'Trocar a estampa (Azul)' });
  await expect(chosen).toBeVisible();
  // ...e volta para a que vem no jogo pelo próprio carrinho.
  await chosen.click();
  await page.getByRole('radio', { name: 'A que vem no jogo' }).click();
  await expect(page.getByRole('button', { name: 'Trocar a estampa', exact: true })).toBeVisible();
  const uid = (await db().collection('sharedCarts').doc(path.split('/').pop()!).get()).get('uid') as string;
  const items = (await db().collection('carts').doc(uid).get()).get('items') as Array<{ swapSku?: string }>;
  expect(items).toHaveLength(1);
  expect(items[0].swapSku).toBeUndefined();
});
