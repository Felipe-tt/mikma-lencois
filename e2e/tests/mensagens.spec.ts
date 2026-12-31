import { test, expect } from '@playwright/test';

import { db } from './db';
import { prepare, staffLogin } from './helpers';

/**
 * E-mail de cliente no painel. O HTML vem de qualquer pessoa: além da
 * limpeza na chegada, aparece num quadro sem scripts. O teste grava direto
 * no banco um HTML que a limpeza não deixaria passar (como se ela falhasse):
 * nada dele pode rodar na página da equipe.
 */
const CONVERSATION_ID = 'e2e-html-perigoso';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});
test.afterEach(async () => {
  await db().recursiveDelete(db().collection('conversations').doc(CONVERSATION_ID));
});

test('e-mail recebido aparece sem rodar script no painel', async ({ page }) => {
  const now = new Date().toISOString();
  const conversation = db().collection('conversations').doc(CONVERSATION_ID);
  await conversation.set({
    customerEmail: 'golpe@e2e.mikma',
    customerName: 'Golpe',
    lastMessagePreview: 'Segue o comprovante',
    lastMessageAt: now,
    unread: true,
    messageCount: 1,
    createdAt: now,
  });
  // Conversa longa: o e-mail em HTML por último, que só ganha altura depois de carregar.
  await Promise.all(
    Array.from({ length: 8 }, (_, i) =>
      conversation
        .collection('messages')
        .doc(`t${i}`)
        .set({
          direction: i % 2 ? 'outbound' : 'inbound',
          from: 'golpe@e2e.mikma',
          text: `Mensagem ${i + 1} da conversa`,
          attachments: [],
          createdAt: new Date(Date.now() - 60_000 + i * 1000).toISOString(),
        }),
    ),
  );
  await conversation
    .collection('messages')
    .doc('m1')
    .set({
      direction: 'inbound',
      from: 'golpe@e2e.mikma',
      to: 'contato@mikma.com.br',
      subject: 'Comprovante',
      text: 'Segue o comprovante',
      html:
        '<p>Segue o comprovante</p><img src="x" onerror="window.parent.__invadiu=1"><script>window.parent.__invadiu=2</script>' +
        '<a id="link" href="/sobre">ver loja</a>',
      attachments: [
        {
          filename: 'fatura‮fdp.exe',
          contentType: 'application/octet-stream',
          path: 'email-attachments/m1/1_fatura.exe',
          isImage: false,
        },
      ],
      createdAt: now,
    });

  await staffLogin(page, 'atende@e2e.mikma', 'senha-e2e-123');
  await page.goto(`/painel/mensagens?c=${CONVERSATION_ID}`);

  const frame = page.locator('iframe[title="Conteúdo do e-mail"]');
  const inner = page.frameLocator('iframe[title="Conteúdo do e-mail"]');
  await expect(inner.getByText('Segue o comprovante')).toBeVisible();
  expect((await frame.getAttribute('sandbox'))?.split(' ')).not.toContain('allow-scripts');
  // Aberta pelo link do aviso (?c=), não só pelo clique na lista, vira lida.
  await expect.poll(async () => (await conversation.get()).data()?.unread).toBe(false);
  // A altura acompanha o texto (o quadro não fica cortado nem com 150px fixos).
  await expect.poll(async () => (await frame.boundingBox())?.height ?? 0).toBeGreaterThan(40);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as { __invadiu?: number }).__invadiu)).toBeUndefined();

  // Abre no fim da conversa, mesmo com o quadro crescendo depois de carregar.
  const conversationScroller = page.locator('div.overflow-y-auto.flex-col').last();
  await expect
    .poll(() => conversationScroller.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(2);

  // Nome do anexo sem o caractere que inverte o texto e esconde o .exe.
  await expect(page.getByText('faturafdp.exe')).toBeVisible();

  // Tema do painel vale lá dentro.
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect(inner.locator('html')).toHaveClass(/dark/);

  // Link abre em outra aba, fora do quadro; o painel continua onde estava.
  const [tab] = await Promise.all([page.waitForEvent('popup'), inner.locator('#link').click()]);
  await tab.waitForLoadState('domcontentloaded');
  expect(new URL(tab.url()).pathname).toBe('/sobre');
  expect(new URL(page.url()).pathname).toBe('/painel/mensagens');
});

test('aviso no sino abre a conversa mesmo já estando em Mensagens, e mesmo antiga', async ({ page }) => {
  // Mais antiga que as 30 da primeira página.
  const conversation = db().collection('conversations').doc(CONVERSATION_ID);
  const others = Array.from({ length: 31 }, (_, i) => db().collection('conversations').doc(`e2e-recente-${i}`));
  const base = { customerEmail: 'antiga@e2e.mikma', unread: false, messageCount: 1, lastMessagePreview: 'Oi' };
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const notice = db().collection('notifications').doc('seller').collection('items').doc('e2e-aviso-conversa');
  await conversation.set({ ...base, customerName: 'Cliente Antiga', lastMessageAt: at(9000), createdAt: at(9000) });
  await Promise.all(
    others.map((ref, i) => ref.set({ ...base, customerName: `Recente ${i}`, lastMessageAt: at(i), createdAt: at(i) })),
  );
  await notice.set({
    type: 'new_message',
    message: 'Mensagem da Cliente Antiga',
    url: `/painel/mensagens?c=${CONVERSATION_ID}`,
    read: false,
    createdAt: new Date(),
  });
  try {
    await staffLogin(page, 'vendedor@e2e.mikma', 'senha-e2e-123');
    await page.goto('/painel/mensagens');
    await expect(page.getByText('Recente 0')).toBeVisible();
    await page
      .getByRole('banner')
      .getByRole('button', { name: /^Notificações/ })
      .click();
    await page.getByText('Mensagem da Cliente Antiga').click();
    await expect(page.getByText('Cliente Antiga').filter({ visible: true }).first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`c=${CONVERSATION_ID}`));
  } finally {
    await Promise.all([notice.delete(), ...others.map(ref => ref.delete())]);
  }
});
