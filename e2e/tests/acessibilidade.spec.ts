import { readFileSync } from 'node:fs';

import { test, expect, devices, type Page } from '@playwright/test';

import { db, forgetPasskeys } from './db';
import { addToCart, login, prepare, staffLogin } from './helpers';

/**
 * Acessibilidade (axe, WCAG 2.1 A/AA e boas práticas) e erros nas páginas
 * principais da loja e do painel: nenhum erro de JavaScript, de CSP (aparece
 * no console) nem resposta 4xx/5xx do próprio site. Roda no celular (padrão
 * da config) nos temas claro e escuro, e no computador (1280px) no claro:
 * cores que passam num tema podem não passar no outro, e o layout largo
 * mostra menus e colunas que o celular esconde.
 */
const AXE = readFileSync(`${process.cwd()}/node_modules/axe-core/axe.min.js`, 'utf8');
const PAGES = [
  '/',
  '/produtos',
  '/produtos/p1',
  '/produtos/p3',
  '/carrinho',
  '/checkout',
  '/sobre',
  '/privacidade',
  '/termos',
  '/trocas-e-devolucoes',
  '/guia-de-tamanhos',
  '/entrar',
  '/cadastro',
  '/politica-de-cookies',
  // Página do link do e-mail de confirmação de login (pergunta "Foi você?").
  `/confirmar-login?email=alguem%40e2e.mikma&token=${'t'.repeat(43)}`,
  // 404 fora da loja (sem header) e dentro dela (produto que não existe).
  '/rota-que-nao-existe',
  '/produtos/produto-que-nao-existe',
];
/** Respondem 404 de propósito: o documento não conta como erro do site. */
const NOT_FOUND = new Set(['/rota-que-nao-existe', '/produtos/produto-que-nao-existe']);
/** Área do cliente, com login (a pílula da conta só aparece assim). */
const CUSTOMER_PAGES = ['/conta', '/conta/pedidos', '/conta/cartoes', '/perfil', '/pedidos', '/favoritos'];

/** Pedido só deste arquivo (apagado no fim), para abrir o detalhe no painel. */
const ORDER_ID = 'e2e-acessibilidade';
const PANEL_PATHS = [
  '/painel',
  '/painel/pedidos',
  `/painel/pedidos/${ORDER_ID}`,
  '/painel/produtos',
  '/painel/produtos/p1',
  '/painel/produtos/novo',
  '/painel/estoque',
  '/painel/estoque/pecas',
  '/painel/estoque/historico',
  '/painel/cupons',
  '/painel/trocas',
  '/painel/mensagens',
  '/painel/relatorios',
  '/painel/configuracoes',
  '/painel/avaliacoes',
  '/painel/manutencao',
  '/painel/seguranca',
];

type Theme = 'claro' | 'escuro';
const DESKTOP = {
  viewport: { width: 1280, height: 800 },
  isMobile: false,
  hasTouch: false,
  deviceScaleFactor: 1,
  userAgent: devices['Desktop Chrome'].userAgent,
};
const VARIANTS: Array<{ nome: string; tema: Theme; tela?: typeof DESKTOP }> = [
  { nome: 'celular, tema claro', tema: 'claro' },
  { nome: 'celular, tema escuro', tema: 'escuro' },
  { nome: 'computador, tema claro', tema: 'claro', tela: DESKTOP },
];

test.beforeAll(async () => {
  const now = new Date().toISOString();
  const customer = await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get();
  await db()
    .collection('orders')
    .doc(ORDER_ID)
    .set({
      userId: customer.docs[0].id,
      customerName: 'Maria Souza',
      customerEmail: 'cliente@e2e.mikma',
      status: 'paid',
      totalCents: 18990,
      createdAt: now,
      updatedAt: now,
      items: [
        {
          productId: 'p1',
          productName: 'Lençol Casal Malha Branco',
          sku: 'p1_v1',
          quantity: 1,
          unitPrice: 18990,
          image: '/hero-mikma.jpg',
          variant: { id: 'v1', size: 'casal', fabric: 'Malha', color: '#F5F1EA', colorName: 'Branco' },
        },
      ],
      payment: { method: 'pix', txId: 'e2e-acessibilidade-tx', paidAt: now },
      delivery: { carrier: 'correios_pac', priceCents: 0, estimatedDays: 5 },
      address: {
        cep: '89010000',
        street: 'Rua XV de Novembro',
        number: '100',
        neighborhood: 'Centro',
        city: 'Blumenau',
        state: 'SC',
      },
      timeline: [
        { status: 'created', at: now },
        { status: 'paid', at: now },
      ],
    });
});

test.afterAll(async () => {
  await db().recursiveDelete(db().collection('orders').doc(ORDER_ID));
});

/** Visita cada página e devolve os problemas: violações do axe e erros. */
async function check(page: Page, baseURL: string, paths: string[], wait: number, theme: Theme) {
  const problems: string[] = [];
  let current = '';
  page.on('console', m => {
    // O próprio 404 da página que não existe também aparece no console.
    if (NOT_FOUND.has(current) && m.text().includes('status of 404')) return;
    if (m.type() === 'error') problems.push(`${current} [console] ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', e => problems.push(`${current} [js] ${String(e).slice(0, 200)}`));
  page.on('response', r => {
    const expected404 = r.status() === 404 && r.request().resourceType() === 'document' && NOT_FOUND.has(current);
    if (r.status() >= 400 && r.url().startsWith(baseURL) && !r.url().includes('/api/app-check') && !expected404) {
      problems.push(`${current} [http ${r.status()}] ${r.url().replace(baseURL, '')}`);
    }
  });
  for (const path of paths) {
    current = path;
    await page.goto(path, { waitUntil: 'load' });
    await page.waitForTimeout(wait);
    const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    if (isDark !== (theme === 'escuro')) problems.push(`${path} não abriu no tema ${theme}`);
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      // @ts-expect-error axe vem do script acima
      const r = await window.axe.run(document, {
        // wcag22aa: área de toque mínima (target-size), entre outras.
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      });
      return r.violations.map(
        (v: { id: string; impact: string; help: string; nodes: Array<{ target: string[] }> }) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes
            .slice(0, 2)
            .map(n => n.target.join(' '))
            .join(' | ')})`,
      );
    });
    for (const v of violations) problems.push(`${path} ${v}`);
  }
  return problems;
}

for (const { nome, tema, tela } of VARIANTS) {
  test.describe(nome, () => {
    if (tela) test.use(tela);

    test.beforeEach(async ({ context }) => {
      await prepare(context);
      // No computador as páginas curtas já mostram o rodapé, e os selos do
      // Trustpilot e do Google carregariam: código de terceiros, fora do
      // nosso controle. Script vazio: fica o que é nosso (o link de reserva).
      const empty = { status: 200, contentType: 'text/javascript', body: '' };
      await context.route('https://widget.trustpilot.com/**', route => route.fulfill(empty));
      await context.route('https://apis.google.com/js/platform.js*', route => route.fulfill(empty));
      // Depois do prepare (que fixa o claro): este script roda por último e vale.
      if (tema === 'escuro') await context.addInitScript(() => localStorage.setItem('mikma-theme', 'dark'));
    });

    test('páginas da loja acessíveis e sem erro', async ({ page, baseURL }) => {
      test.setTimeout(180_000);
      const problems = await check(page, baseURL!, PAGES, 1500, tema);
      expect(problems, problems.join('\n')).toEqual([]);
    });

    // Carrinho e checkout vazios não mostram as etapas da compra, e sem
    // login não aparece a pílula da conta no topo: as duas tinham falhas.
    test('carrinho e checkout com produto, e área do cliente', async ({ page, baseURL }) => {
      test.setTimeout(180_000);
      await addToCart(page, 'p1');
      const cart = await check(page, baseURL!, ['/carrinho', '/checkout'], 1500, tema);
      expect(cart, cart.join('\n')).toEqual([]);
      // Outro IP para a área do cliente: cada página consulta a manutenção
      // e o limite é 20 por minuto por IP (o carrinho e o login já gastaram).
      await page.context().setExtraHTTPHeaders({
        'x-mikma-edge': 'e2e-edge',
        'cf-connecting-ip': `198.51.100.${VARIANTS.findIndex(v => v.nome === nome) + 1}`,
      });
      await login(page, 'cliente@e2e.mikma', 'senha-e2e-123');
      const account = await check(page, baseURL!, CUSTOMER_PAGES, 2000, tema);
      expect(account, account.join('\n')).toEqual([]);
    });

    test('telas do painel acessíveis e sem erro', async ({ page, baseURL }) => {
      test.setTimeout(300_000);
      // Conta só deste arquivo: cada variação cria uma passkey, e o limite
      // é 10 por conta a cada 10 minutos (o correios.spec usa equipe1 a 6).
      await forgetPasskeys('equipe8@e2e.mikma');
      await staffLogin(page, 'equipe8@e2e.mikma', 'senha-e2e-123');
      if (tela) {
        // No computador o menu lateral tem 12 links antes da tela: o
        // primeiro Tab oferece o atalho, e ele leva o foco ao conteúdo.
        await page.goto('/painel');
        // Pelo papel, não pelo id: a moldura vem no HTML e, enquanto o React
        // troca o trecho que chegou em streaming, uma cópia escondida dela
        // fica alguns quadros no documento (fora da árvore de acessibilidade).
        const main = page.getByRole('main');
        await main.waitFor();
        await page.keyboard.press('Tab');
        const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
        await expect(skip).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(main).toBeFocused();
      }
      // Com login, o Firestore mantém a conexão aberta: espera fixa, sem "rede parada".
      const problems = await check(page, baseURL!, PANEL_PATHS, 2500, tema);
      expect(problems, problems.join('\n')).toEqual([]);
    });
  });
}

test.describe('teclado e movimento', () => {
  test.beforeEach(async ({ context }) => {
    await prepare(context);
  });

  test('lista de opções (Ordenar) funciona só com o teclado', async ({ page }) => {
    await page.goto('/produtos');
    const button = page.getByRole('combobox', { name: 'Ordenar produtos' });
    await button.focus();
    await page.keyboard.press('Enter');
    const list = page.getByRole('listbox');
    await expect(list).toBeFocused();
    // Esc fecha só a lista e o foco volta ao botão.
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(button).toBeFocused();
    // Setas escolhem a opção, Enter confirma.
    await page.keyboard.press('ArrowDown');
    await expect(list).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(list).toHaveAttribute('aria-activedescendant', /opt-1$/);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/ordem=preco_asc/);
    await expect(button).toBeFocused();
    await expect(button).toHaveText(/Menor preço/);
  });

  test('modal de adicionado: o Tab fica nele e o Esc devolve o foco ao botão', async ({ page }) => {
    await page.goto('/produtos/p1');
    // No celular o botão que aparece é o da barra fixa de baixo.
    const add = page
      .getByRole('button', { name: /^Adicionar ao carrinho$/ })
      .filter({ visible: true })
      .first();
    const dialog = page.getByRole('dialog', { name: 'Adicionado ao carrinho' });
    // Antes de a página hidratar o Enter não faz nada: tenta de novo.
    await expect(async () => {
      await add.focus();
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('button', { name: /^Ver carrinho/ })).toBeFocused({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate(d => d.contains(document.activeElement))).toBe(true);
    }
    // O "Ver carrinho" tem autoFocus: o foco voltava para ele e caía no
    // <body> quando o modal saía (o próximo Tab começava do topo).
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(add).toBeFocused();
  });

  test('entrar: e-mail sem conta deixa o foco na senha, com o erro anunciado', async ({ page }) => {
    await page.goto('/entrar');
    await page.fill('#login-email', 'ninguem@e2e.mikma');
    await page.fill('#login-senha', 'senha-errada-123');
    await page.locator('#login-senha').press('Enter');
    await expect(page.locator('#login-erro')).toHaveText(/E-mail ou senha incorretos/);
    // O botão desabilitado enquanto entrava jogava o foco no <body>.
    await expect(page.locator('#login-senha')).toBeFocused();
  });

  test.describe('movimento reduzido', () => {
    test.use({ contextOptions: { reducedMotion: 'reduce' } });

    test('spinner continua girando devagar e o skeleton fica parado', async ({ page }) => {
      await page.goto('/sobre');
      const styles = await page.evaluate(() => {
        document.body.insertAdjacentHTML(
          'beforeend',
          '<span id="e2e-spin" class="spinner"></span><div id="e2e-sk" class="skeleton" style="height:20px"></div>',
        );
        const spin = getComputedStyle(document.getElementById('e2e-spin')!);
        const sk = getComputedStyle(document.getElementById('e2e-sk')!, '::after');
        return { spin: spin.animationName, spinDur: spin.animationDuration, sk: sk.animationName };
      });
      expect(styles.spin).toBe('spin');
      expect(styles.spinDur).toBe('2.5s');
      expect(styles.sk).toBe('none');
    });
  });
});
