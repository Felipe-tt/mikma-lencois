import { test, expect, type Page, type Request } from '@playwright/test';

import { login, prepare } from './helpers';

/**
 * O painel desenha o topo, a barra de baixo e o esqueleto antes de o login
 * confirmar quem é a pessoa. Quem não é da equipe continua saindo do painel
 * como antes e nenhuma consulta de dados da loja sai do navegador.
 */
const STORE_DATA = /orders|conversations|notifications|staffPrefs|returns|coupons|stock/;

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

/** Leituras do banco e chamadas de API do painel feitas enquanto a página está no painel. */
function watchPanelReads(page: Page) {
  const seen: string[] = [];
  page.on('request', (req: Request) => {
    if (!new URL(page.url()).pathname.startsWith('/painel')) return;
    const url = req.url();
    const isDb = url.includes(':8080/');
    const body = isDb ? decodeURIComponent(req.postData() ?? '') : '';
    if ((isDb && STORE_DATA.test(body + url)) || /\/api\/(orders|stock|staff|reports|panel)/.test(url)) {
      seen.push(url.split('?')[0]);
    }
  });
  return seen;
}

test('sem login, o painel manda para a tela de entrar sem ler nada', async ({ page }) => {
  const reads = watchPanelReads(page);
  for (const path of ['/painel', '/painel/pedidos']) {
    await page.goto(path);
    await page.waitForURL(u => u.pathname === '/entrar', { timeout: 20_000 });
  }
  expect(reads).toEqual([]);
});

test('cliente que não é da equipe volta para a loja sem ver dados', async ({ page }) => {
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  const reads = watchPanelReads(page);
  for (const path of ['/painel', '/painel/pedidos', '/painel/mensagens']) {
    await page.goto(path);
    await page.waitForURL(u => u.pathname === '/', { timeout: 20_000 });
  }
  expect(reads).toEqual([]);
  // Nada do painel ficou na tela da loja.
  await expect(page.getByText('Últimos pedidos')).toHaveCount(0);
});

test('o topo e a barra do painel aparecem já no HTML, antes do login', async ({ request }) => {
  const html = await (await request.get('/painel/pedidos', { headers: { 'x-mikma-edge': 'e2e-edge' } })).text();
  // Título da tela e a barra de baixo: texto na primeira pintura.
  expect(html).toContain('aria-label="Navegação principal"');
  expect(html).toMatch(/<span class="font-display text-lg text-ink">Pedidos<\/span>/);
  expect(html).toContain('<span class="sr-only">Carregando pedidos</span>');
  // E nada de dado: e-mail de quem entrou não vai no HTML.
  expect(html).not.toMatch(/@e2e\.mikma/);
});
