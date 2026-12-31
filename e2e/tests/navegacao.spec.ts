import { type Page, test, expect } from '@playwright/test';

import { prepare } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

test('visitante navega pela loja sem erros', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/');
  await expect(page).toHaveTitle(/Mikma/);

  await page.goto('/produtos');
  const first = page.locator('a[href^="/produtos/p"]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: /Adicionar ao carrinho/ }).first()).toBeVisible();

  for (const path of ['/sobre', '/guia-de-tamanhos', '/trocas-e-devolucoes']) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
  }
  expect(errors).toEqual([]);
});

test('rodapé mostra a nota do Google Maps com link para o Google', async ({ page }) => {
  await page.goto('/sobre');
  const badge = page.getByRole('link', { name: /4,9 de 5, 37 avaliações · Google Maps/ });
  await expect(badge).toBeVisible();
  await expect(badge).toHaveAttribute('href', 'https://maps.google.com/?cid=1');
  await expect(badge).toHaveAttribute('rel', 'noopener noreferrer');
});

test('páginas de máquina respondem (feed, llms.txt, catálogo, security.txt)', async ({ request }) => {
  for (const [path, type] of [
    ['/feed/google.xml', 'xml'],
    ['/llms.txt', 'text/plain'],
    ['/catalogo.json', 'json'],
    ['/.well-known/security.txt', 'text/plain'],
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-type'], path).toContain(type);
  }
  // RFC 9116: contato e validade futura.
  const sec = await (await request.get('/.well-known/security.txt')).text();
  expect(sec).toMatch(/^Contact: /m);
  expect(Date.parse(sec.match(/^Expires: (.+)$/m)![1])).toBeGreaterThan(Date.now());
});

test('busca aceita erro de digitação e medida', async ({ page }) => {
  await page.goto('/produtos?q=lencol%20kng');
  await expect(page.getByText('Jogo de Cama King Malha Cinza').filter({ visible: true }).first()).toBeVisible();
  await page.goto('/produtos?q=158x198');
  await expect(page.getByText('Lençol Queen Malha Areia').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Lençol Casal Malha Branco')).toHaveCount(0);
});

test('filtro de tamanho mostra só aquele tamanho', async ({ page }) => {
  await page.goto('/produtos');
  await page
    .getByRole('navigation', { name: 'Tamanho' })
    .getByRole('link', { name: /^Casal/ })
    .click();
  await expect(page).toHaveURL(/tamanho=casal/);
  await expect(page.getByText('Lençol Casal Malha Branco').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Lençol Queen Malha Areia')).toHaveCount(0);
  await expect(page.getByText('Jogo de Cama King Malha Cinza')).toHaveCount(0);
});

test('WhatsApp discreto: produto abre a conversa com o nome do produto', async ({ page }) => {
  await page.goto('/produtos/p1');
  const link = page.getByRole('link', { name: 'Dúvida? Fale no WhatsApp' }).filter({ visible: true }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  expect(href).toContain('https://wa.me/5547999990000');
  expect(decodeURIComponent(href!.replace(/\+/g, ' '))).toContain('Lençol Casal Malha Branco');
  // Na página do produto não tem botão flutuante (já tem o link e a barra de compra).
  await expect(page.locator('.wa-float')).toHaveCount(0);
});

test('compartilhar produto: folha do aparelho e, sem ela, copia o link', async ({ page }) => {
  // Aparelho com folha de compartilhar: recebe nome e link limpo do produto.
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: unknown[] };
    w.__shared = [];
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: unknown) => {
        w.__shared.push(data);
      },
    });
  });
  await page.goto('/produtos/p1?utm_source=teste');
  await page.getByRole('button', { name: 'Compartilhar produto' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared))
    .toEqual([
      {
        title: 'Lençol Casal Malha Branco',
        text: 'Lençol Casal Malha Branco',
        url: `${new URL(page.url()).origin}/produtos/p1`,
      },
    ]);
});

test('compartilhar sem folha do aparelho copia o link e avisa', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          w.__copied.push(t);
        },
      },
    });
  });
  await page.goto('/produtos/p1');
  await page.getByRole('button', { name: 'Compartilhar produto' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Link copiado' })).toHaveCount(1);
  // O aviso também aparece na tela, perto do botão (não só para o leitor de tela).
  await expect(page.locator('span[aria-hidden="true"]').filter({ hasText: /^Link copiado$/ })).toHaveCSS(
    'opacity',
    '1',
  );
  expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([
    `${new URL(page.url()).origin}/produtos/p1`,
  ]);
});

test('busca sem resultado oferece produtos em vez de filtros que não filtram nada', async ({ page }) => {
  await page.goto('/produtos?q=xyzabc');
  // No conteúdo: enquanto a página chega, o texto existe também numa cópia
  // escondida do React, por uns 50 ms.
  await expect(page.getByRole('main').getByText('Nada encontrado para “xyzabc”')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Categoria' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Tamanho' })).toHaveCount(0);
  const picks = page.getByRole('region', { name: 'Escolhas da semana' });
  await expect(picks.locator('a[href^="/produtos/p"]').first()).toBeVisible();

  // Com filtro ligado eles continuam: é um deles que está escondendo o produto.
  await page.goto('/produtos?q=xyzabc&tamanho=casal');
  await expect(page.getByRole('navigation', { name: 'Tamanho' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Buscar em todo o catálogo' })).toBeVisible();
});

test('início: "Ver produtos" abre a lista já baixada, sem esperar o servidor', async ({ page }) => {
  const list = (url: string) => new URL(url).pathname === '/produtos';
  let prefetched = 0;
  page.on('response', r => {
    if (list(r.url()) && r.request().headers()['next-router-prefetch']) prefetched++;
  });
  await page.goto('/');
  const button = page.getByRole('main').getByRole('link', { name: 'Ver produtos' }).first();
  await expect(button).toBeVisible();
  await expect.poll(() => prefetched).toBeGreaterThan(1);
  await page.waitForLoadState('networkidle');

  // Daqui em diante o servidor não responde mais nada da lista.
  await page.route(
    url => list(url.href),
    () => {},
  );
  await button.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Todos os produtos' })).toBeVisible({ timeout: 4000 });
  await expect(
    page
      .getByRole('main')
      .getByRole('link', { name: /Lençol Queen Malha Areia/ })
      .first(),
  ).toBeVisible();
});

/** Arquivos com o SDK do banco (Firestore) que a página baixou; espera as respostas em andamento. */
function watchFirestoreSdk(page: Page) {
  const found: string[] = [];
  const bodies: Array<Promise<void>> = [];
  page.on('response', r => {
    if (!/\/_next\/static\/.*\.js/.test(r.url())) return;
    bodies.push(
      r.text().then(
        t => void (t.includes('firestore.googleapis.com') && found.push(r.url())),
        () => {},
      ),
    );
  });
  return async () => {
    await Promise.all(bodies);
    return found;
  };
}

test('visitante abre a sacola vazia sem baixar o SDK do banco', async ({ page }) => {
  const sdk = watchFirestoreSdk(page);
  await page.goto('/');
  await page
    .getByRole('banner')
    .getByRole('link', { name: /carrinho/i })
    .click();
  await expect(page.getByRole('heading', { name: 'Seu carrinho está vazio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entre para ver o carrinho salvo' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await sdk()).toEqual([]);
});

test('produto: o SDK do banco vem ao escolher a quantidade, não ao rolar', async ({ page }) => {
  const sdk = watchFirestoreSdk(page);
  await page.goto('/produtos/p1');
  await page.mouse.wheel(0, 600);
  await page.waitForLoadState('networkidle');
  expect(await sdk()).toEqual([]);
  await page.getByRole('button', { name: 'Aumentar quantidade' }).click();
  await expect.poll(async () => (await sdk()).length).toBeGreaterThan(0);
});
