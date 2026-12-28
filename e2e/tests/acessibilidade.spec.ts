import { readFileSync } from 'node:fs';

import { test, expect, devices, type Page } from '@playwright/test';

import { db, forgetPasskeys } from './db';
import { addToCart, continueWithEmail, login, prepare, staffLogin } from './helpers';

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

/**
 * Tela do painel montada de verdade. O PanelGuard mostra a moldura com o
 * esqueleto até o login e a segunda etapa conferirem (`ready`) e só então
 * monta a tela; com a máquina ocupada (suíte inteira) isso passava da espera
 * fixa e o axe rodava no esqueleto. Todo esqueleto do painel é sem h1 e toda
 * tela tem um; depois, espera a tela tirar o próprio esqueleto (aria-busy,
 * o mesmo sinal do usePrefetchAfterScreen).
 */
async function panelScreenReady(page: Page) {
  const content = page.locator('#painel-conteudo');
  await content.locator('h1').first().waitFor({ state: 'attached' });
  await expect(content.locator('[aria-busy="true"]')).toHaveCount(0);
}

/** Visita cada página e devolve os problemas: violações do axe e erros. */
async function check(
  page: Page,
  baseURL: string,
  paths: string[],
  wait: number,
  theme: Theme,
  ready?: (page: Page) => Promise<void>,
) {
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
    await ready?.(page);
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
        // Só com a tela pronta: antes disso a moldura ainda troca de lugar
        // (o trecho em streaming entra no lugar do esqueleto da raiz e o
        // esqueleto do painel dá lugar à tela), e com a máquina ocupada o
        // Tab e o Enter caíam no meio da troca.
        await panelScreenReady(page);
        const main = page.getByRole('main');
        await page.keyboard.press('Tab');
        const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
        await expect(skip).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(main).toBeFocused();
      }
      // Com login, o Firestore mantém a conexão aberta: espera fixa, sem "rede parada".
      const problems = await check(page, baseURL!, PANEL_PATHS, 2500, tema, panelScreenReady);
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
    // A senha vem no segundo passo (o primeiro é só o e-mail).
    await continueWithEmail(page);
    await expect(page.locator('#login-senha')).toBeFocused();
    await page.fill('#login-senha', 'senha-errada-123');
    await page.locator('#login-senha').press('Enter');
    await expect(page.locator('#login-erro')).toHaveText(/E-mail ou senha incorretos/);
    // O botão desabilitado enquanto entrava jogava o foco no <body>.
    await expect(page.locator('#login-senha')).toBeFocused();
  });

  // Em cada formulário de conta: com erro, o foco vai ao campo certo (que
  // ganha aria-invalid e o erro no aria-describedby) ou fica no botão, que
  // não é mais desabilitado (o foco caía no <body>). O erro de um campo não
  // é role="alert": o leitor de tela já o lê ao focar o campo.
  async function expectFieldError(page: Page, id: string, errorId: string) {
    const field = page.locator(`#${id}`);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAttribute('aria-describedby', errorId);
    await expect(page.locator(`#${errorId}`)).toBeVisible();
    await expect(page.locator(`#${errorId}`)).not.toHaveAttribute('role', 'alert');
  }

  test('cadastro, etapa 1: campo vazio recebe o foco; erro do site fica no botão, sem envio duplo', async ({
    page,
  }) => {
    await page.goto('/cadastro');
    const submit = page.getByRole('button', { name: 'Continuar', exact: true });
    // Antes de hidratar o clique não chega ao React: tenta de novo.
    await expect(async () => {
      await submit.click();
      // O campo tem autoFocus: o que prova a mudança é o erro aparecer e o
      // foco voltar a ele depois do clique no botão.
      await expect(page.locator('#err-name')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expectFieldError(page, 'cad-nome', 'err-name');

    let sent = 0;
    await page.route('**/api/auth/send-verification', async route => {
      sent++;
      await new Promise(r => setTimeout(r, 400));
      await route.fulfill({
        status: 429,
        json: { error: 'Já enviamos um link para este e-mail. Aguarde alguns minutos.' },
      });
    });
    await page.fill('#cad-nome', 'Nina Prado');
    await page.fill('#cad-email', 'nina@e2e.mikma');
    await submit.focus();
    // Dois toques seguidos (60 ms) enquanto envia. Pelo Playwright o
    // segundo clique esperaria o aria-disabled sair.
    await submit.evaluate((b: HTMLButtonElement) => {
      b.click();
      setTimeout(() => b.click(), 60);
    });
    await expect(page.getByRole('alert').filter({ hasText: /Aguarde alguns minutos/ })).toBeVisible();
    await expect(submit).toBeFocused();
    expect(sent).toBe(1);
  });

  test('cadastro, senha: senha curta e termos sem aceite levam o foco ao campo', async ({ page }) => {
    await page.goto('/cadastro?step=password&email=nina%40e2e.mikma&token=t');
    const submit = page.getByRole('button', { name: 'Criar minha conta' });
    await page.fill('#cad-senha', 'curta');
    await expect(async () => {
      await submit.click();
      await expect(page.locator('#cad-senha')).toBeFocused({ timeout: 2_000 });
      await expect(page.locator('#err-password')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expectFieldError(page, 'cad-senha', 'err-password');

    // A senha é pedida uma vez só (com "Mostrar"); o que falta agora é o aceite.
    await expect(page.locator('#cad-senha2')).toHaveCount(0);
    await page.fill('#cad-senha', 'varanda lilás com cortina de linho 1987');
    await submit.click();
    await expectFieldError(page, 'cad-lgpd', 'err-lgpd');
    await expect(page.locator('#cad-senha')).toHaveAttribute('aria-invalid', 'false');
  });

  test('redefinir senha: erro do campo vai ao campo; link vencido é anunciado e o foco fica no botão', async ({
    page,
  }) => {
    await page.route('**/api/auth/reset-password**', route =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: { ok: true } })
        : route.fulfill({ status: 400, json: { error: 'Link expirado. Solicite um novo.' } }),
    );
    await page.goto('/redefinir-senha?email=nina%40e2e.mikma&token=t');
    const submit = page.getByRole('button', { name: 'Salvar nova senha' });
    await page.fill('#nova-senha', 'curta');
    await expect(async () => {
      await submit.click();
      await expect(page.locator('#nova-senha-erro')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expectFieldError(page, 'nova-senha', 'nova-senha-erro');

    // Uma senha só (com "Mostrar"): sem o campo de repetir.
    await expect(page.locator('#nova-senha2')).toHaveCount(0);
    await page.fill('#nova-senha', 'varanda lilás com cortina de linho 1987');
    await submit.click();
    await expect(page.getByRole('alert').filter({ hasText: /Link expirado/ })).toBeVisible();
    await expect(submit).toBeFocused();
    await expect(page.locator('#nova-senha')).toHaveAttribute('aria-invalid', 'false');
  });

  test('esqueci a senha (/entrar): vem com o e-mail digitado e, depois de enviar, o foco vai ao título', async ({
    page,
  }) => {
    await page.route('**/api/auth/send-reset', route => route.fulfill({ json: { ok: true } }));
    await page.goto('/entrar');
    await page.fill('#login-email', 'nina@e2e.mikma');
    await continueWithEmail(page);
    await page.getByRole('button', { name: 'Esqueci minha senha' }).first().click();
    await expect(page.locator('#forgot-email')).toBeFocused();
    await expect(page.locator('#forgot-email')).toHaveValue('nina@e2e.mikma');
    await page.locator('#forgot-email').press('Enter');
    // O formulário some com o foco dentro: sem isto ele cairia no <body>.
    await expect(page.getByRole('heading', { name: 'Veja seu e-mail' })).toBeFocused();
  });

  test('modal de login: senha errada volta o foco à senha; cadastro vazio, ao nome', async ({ page }) => {
    await page.goto('/produtos');
    const dialog = page.getByRole('dialog');
    await expect(async () => {
      await page.getByRole('button', { name: 'Adicionar aos favoritos' }).first().click();
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.fill('#modal-login-email', 'ninguem@e2e.mikma');
    await page.fill('#modal-login-senha', 'senha-errada-123');
    await page.locator('#modal-login-senha').press('Enter');
    await expect(page.locator('#modal-login-erro')).toHaveText(/E-mail ou senha incorretos/);
    // Antes o foco saía do modal (botão desabilitado) e caía no <body>.
    await expectFieldError(page, 'modal-login-senha', 'modal-login-erro');

    await dialog.getByRole('button', { name: 'Criar conta grátis' }).click();
    await expect.poll(() => dialog.evaluate(d => d.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Continuar', exact: true }).click();
    await expectFieldError(page, 'modal-signup-name', 'modal-err-name');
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
