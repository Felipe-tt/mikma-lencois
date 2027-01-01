import { test, expect, type Page } from '@playwright/test';

import { login, prepare } from './helpers';

/**
 * Orçamento de desempenho no celular: cada página da vitrine abre num
 * aparelho mais lento (CPU 4x mais lenta, rede 4G fraca) e não pode passar
 * dos limites abaixo. Uma mudança que deixe o site pesado ou lento quebra o
 * CI aqui, antes de chegar ao cliente.
 *
 * Os limites têm folga sobre o medido (o runner do GitHub varia de uma
 * rodada para outra): o objetivo é pegar piora grande, não oscilação.
 */
const BUDGET = {
  /** Maior elemento visível desenhado (LCP), em ms. Medido: ~2 s. */
  lcpMs: 4500,
  /** Pulos de layout (CLS). Medido: 0. */
  cls: 0.1,
};
/** JavaScript que o HTML da página pede para abrir (comprimido), em KB, por página. */
const JS_KB = {
  vitrine: 260, // medido: 176 (home) e 188 (/produtos)
  produto: 290, // medido: 202
  conta: 290, // /entrar, sem o SDK do Firebase (ele baixa depois de pintar)
};

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

async function measure(page: Page, path: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  // "4G lento" do Lighthouse: 150 ms de latência, 1,6 Mbps de download.
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: number; __cls: number; __pulos: string[] };
    w.__lcp = 0;
    w.__cls = 0;
    w.__pulos = [];
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) w.__lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => {
      type Pulo = PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
        sources?: Array<{ node?: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }>;
      };
      for (const e of l.getEntries() as Pulo[]) {
        if (e.hadRecentInput) continue;
        w.__cls += e.value;
        // Quem pulou e de onde para onde: o número sozinho não diz o que corrigir.
        if (e.value < 0.01) continue;
        for (const { node, previousRect: a, currentRect: b } of e.sources ?? []) {
          const el = node instanceof Element ? node : node?.parentElement;
          const quem = `${el?.tagName}.${el?.getAttribute('class') ?? ''}`.slice(0, 80);
          const caixa = (q: DOMRectReadOnly) => [q.x, q.y, q.width, q.height].map(Math.round).join(',');
          w.__pulos.push(`${Math.round(e.startTime)}ms ${quem} [${caixa(a)}] para [${caixa(b)}]`);
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  await page.goto(path, { waitUntil: 'load' });
  // LCP só fecha com interação ou ao esconder a página; espera a rede assentar.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);

  // JS que o HTML da página pede para abrir (as tags <script src> e os
  // preloads de script). É fixo para um mesmo build: o que o Next carrega
  // depois, sob demanda ou pré-carregando links, varia com o tempo de rede
  // e não entra (antes a conta mudava de 202 para 459 KB entre rodadas).
  const html = await (await page.request.get(path)).text();
  const critical = [
    ...html.matchAll(
      /<script[^>]+src="([^"]+\.js)"|<link[^>]+rel="preload"[^>]+as="script"[^>]+href="([^"]+)"|<link[^>]+href="([^"]+\.js)"[^>]+rel="preload"/g,
    ),
  ].map(m => m[1] ?? m[2] ?? m[3]);

  return page.evaluate(criticalPaths => {
    const w = window as unknown as { __lcp: number; __cls: number; __pulos: string[] };
    const wanted = new Set(criticalPaths.map(p => new URL(p, location.href).pathname));
    const js = performance
      .getEntriesByType('resource')
      .filter(r => new URL(r.name).origin === location.origin && wanted.has(new URL(r.name).pathname))
      .reduce((s, r) => s + (r as PerformanceResourceTiming).encodedBodySize, 0);
    return {
      lcpMs: Math.round(w.__lcp),
      cls: Number(w.__cls.toFixed(3)),
      pulos: w.__pulos,
      jsKb: Math.round(js / 1024),
      scripts: wanted.size,
    };
  }, critical);
}

function check(
  label: string,
  m: { lcpMs: number; cls: number; pulos: string[]; jsKb: number; scripts: number },
  jsKb: number,
) {
  expect(m.scripts, `${label}: achou os scripts do HTML`).toBeGreaterThan(0);
  console.log(`desempenho ${label}: ${JSON.stringify(m)}`);
  expect(m.jsKb, `${label}: JavaScript em KB`).toBeLessThanOrEqual(jsKb);
  expect(m.lcpMs, `${label}: LCP em ms`).toBeLessThanOrEqual(BUDGET.lcpMs);
  expect(m.cls, `${label}: CLS ${m.pulos.join(' | ')}`).toBeLessThanOrEqual(BUDGET.cls);
}

for (const path of ['/', '/produtos']) {
  test(`orçamento de desempenho no celular: ${path}`, async ({ page }) => {
    check(path, await measure(page, path), JS_KB.vitrine);
  });
}

test('orçamento de desempenho no celular: /entrar', async ({ page }) => {
  check('/entrar', await measure(page, '/entrar'), JS_KB.conta);
});

test('orçamento de desempenho no celular: página de produto', async ({ page }) => {
  await page.goto('/produtos');
  const href = await page.locator('a[href^="/produtos/p"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  check(href!, await measure(page, href!), JS_KB.produto);
});

test('home pré-carrega só a foto do hero, e no celular o cartão baixa uma foto só', async ({ page }) => {
  // Foto de produto pré-carregada na home disputava a banda com o hero (LCP).
  const html = await (await page.request.get('/')).text();
  const preloads = [...html.matchAll(/<link[^>]+rel="preload"[^>]*>/g)]
    .map(m => m[0])
    .filter(l => /as="image"/.test(l));
  // Com a página aberta: sem ela, o celular mede como tela larga.
  await page.goto('/');
  // Duas versões da mesma foto (em pé no celular, deitada no resto): em cada tela vale uma só.
  for (const [width, photo] of [
    [390, 'hero-mikma-celular.jpg'],
    [639, 'hero-mikma-celular.jpg'],
    [640, 'hero-mikma.jpg'],
    [1440, 'hero-mikma.jpg'],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const active = await page.evaluate(
      tags =>
        tags.filter(t => {
          const media = /media="([^"]*)"/.exec(t)?.[1];
          return !media || matchMedia(media).matches;
        }),
      preloads,
    );
    expect(active, `preloads de imagem da home em ${width}px`).toHaveLength(1);
    expect(active[0]).toContain(photo);
  }
  await page.setViewportSize({ width: 412, height: 839 });

  // Pixel 7 não tem mouse: a segunda foto (que só aparece no hover) não vai para a página.
  await page.goto('/produtos');
  const card = page.locator('a[href^="/produtos/p"]').first();
  await expect(card.locator('img').first()).toBeVisible();
  await expect(card.locator('img')).toHaveCount(1);
});

/** Avisa quando o SDK do Auth do Firebase baixa (o endereço da API só existe nele). */
function vigiarAuth(page: Page) {
  const visto = { auth: false };
  page.on('response', r => {
    if (!/\.js$/.test(new URL(r.url()).pathname)) return;
    void r.text().then(
      t => (visto.auth ||= t.includes('identitytoolkit.googleapis.com')),
      () => {},
    );
  });
  return visto;
}

test('vitrine de quem nunca entrou abre sem o SDK do login, que vem no primeiro toque', async ({ page }) => {
  const visto = vigiarAuth(page);
  for (const path of ['/', '/produtos', '/produtos/p1']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(visto.auth, `${path} sem toque`).toBe(false);
  }
  await page.mouse.wheel(0, 300);
  await expect.poll(() => visto.auth).toBe(true);
  // Firebase respondeu que não há conta: a próxima visita também abre leve.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('mikma-sem-conta'))).toBe('1');
  visto.auth = false;
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(visto.auth, 'segunda visita').toBe(false);
});

test('quem já entrou vê a conta na vitrine sem precisar tocar em nada', async ({ page }) => {
  await page.goto('/entrar');
  await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
  await expect(page).not.toHaveURL(/entrar/);
  await page.goto('/');
  await expect(page.getByRole('link', { name: /minha conta|área do cliente|maria/i }).first()).toBeVisible();
  // Conta de antes desta marca existir: sem ela, o banco do Firebase diz que há conta.
  expect(await page.evaluate(() => localStorage.getItem('mikma-sem-conta'))).toBeNull();
});

test('login só desenha com o formulário inteiro, mesmo com o HTML chegando partido', async ({ page }) => {
  for (const path of ['/entrar', '/cadastro']) {
    const html = await (await page.request.get(path)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    const espera = head.match(/<link[^>]+rel="expect"[^>]*>/)?.[0] ?? '';
    expect(espera, path).toContain('blocking="render"');
    // O alvo existe e vem depois do formulário: sem ele, nada seria esperado.
    const id = espera.match(/href="#([^"]+)"/)?.[1];
    expect(html.indexOf(`id="${id}"`), path).toBeGreaterThan(html.indexOf('</form>'));
  }
});
