import { test, expect, type Page } from '@playwright/test';

import { continueWithEmail, prepare } from './helpers';

/**
 * O lençol das telas de conta (src/app/(auth)/_conta/cena): trocar de passo
 * desfia o texto antigo e tece o novo. Aqui: o que nunca vai na
 * estampa, e o que acontece no aparelho que não dá conta da animação.
 */
const EMAIL = 'rita@exemplo.com';
const SENHA = 'segredo-9731';
const ERRO = 'E-mail ou senha incorretos';

test.beforeEach(async ({ context, page }) => {
  await prepare(context);
  await page.route('**/api/auth/login', route => route.fulfill({ status: 401, json: { error: `${ERRO}.` } }));
});

/** O navegador dos testes não tem placa de vídeo, e sem ela a cena nem monta. */
const comPlaca = (page: Page) =>
  page.addInitScript(() => {
    const original = WebGLRenderingContext.prototype.getParameter;
    WebGLRenderingContext.prototype.getParameter = function (n: number) {
      return n === 0x9246 ? 'placa' : original.call(this, n);
    };
  });
const cena = (page: Page) => page.locator('.aut-pagina[data-cena]');

/** Anda o relógio da página: o vento passa igual, por mais lento que seja o computador do teste. */
async function andar(page: Page, ms: number) {
  for (let t = 0; t < ms; t += 40) await page.clock.runFor(40);
}
async function errarSenha(page: Page) {
  await page.fill('#login-senha', SENHA);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

test('o vento leva o texto do passo, e nunca a senha nem o recado de erro', async ({ page }) => {
  test.slow();
  await comPlaca(page);
  await page.addInitScript(() => {
    const escrito: string[] = [];
    Object.assign(window, { escrito });
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (...a: Parameters<typeof original>) {
      escrito.push(a[0]);
      return original.apply(this, a);
    };
  });
  const impresso = () => page.evaluate(() => (window as unknown as { escrito: string[] }).escrito.join(' '));

  await page.clock.install();
  await page.goto('/entrar');
  await page.fill('#login-email', EMAIL);
  await expect(cena(page)).toHaveCount(1);
  await page.clock.pauseAt(Date.now() + 60_000);
  await andar(page, 2000);

  await continueWithEmail(page);
  await expect(page.locator('.aut-pagina[data-virando="ida"]')).toHaveCount(1);
  await expect(page.locator('#login-senha')).toBeFocused();
  await andar(page, 1600);
  await expect(page.locator('.aut-pagina[data-virando]')).toHaveCount(0);
  expect(await impresso()).toContain(EMAIL);

  // Senha à mostra e o recado de erro na tela, o pior caso.
  await errarSenha(page);
  await andar(page, 400);
  await expect(page.locator('#login-erro')).toContainText(ERRO);
  await page.getByRole('button', { name: /Mostrar/ }).click();
  await expect(page.locator('#login-senha')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('.aut-pagina[data-virando="volta"]')).toHaveCount(1);
  await andar(page, 1600);

  const tudo = await impresso();
  expect(tudo).toContain('Digite sua senha.');
  expect(tudo).not.toContain(SENHA);
  expect(tudo).not.toMatch(/•|incorret/);
});

test('o recado de senha errada não empurra o campo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/entrar');
  await page.fill('#login-email', EMAIL);
  await continueWithEmail(page);
  const campo = page.locator('#login-senha');
  const antes = await campo.boundingBox();
  await errarSenha(page);
  await expect(page.locator('#login-erro')).toBeVisible();
  expect((await campo.boundingBox())?.y).toBeCloseTo(antes?.y ?? 0, 0);
});

/** O fade do CSS, que entra quando o vento não passa. */
const fades = (page: Page) =>
  page.evaluate(() =>
    document
      .querySelector('.aut-passo')!
      .getAnimations()
      .map(a => ({ nome: (a as CSSAnimation).animationName, ms: a.effect?.getComputedTiming().duration })),
  );

test('sem WebGL a página fica com o quadro parado e os passos trocam num fade', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: Parameters<typeof original>) {
      return /webgl/.test(a[0]) ? null : original.apply(this, a);
    } as typeof original;
  });
  await page.goto('/entrar');
  await page.fill('#login-email', EMAIL);
  await page.waitForTimeout(2500); // o tempo de a cena tentar montar
  await expect(page.locator('.aut-pagina canvas')).toHaveCount(0);
  await expect(page.locator('.aut-logo')).toBeVisible();
  await continueWithEmail(page);
  await expect(page.locator('#login-senha')).toBeFocused();
  expect(await fades(page)).toEqual([{ nome: 'motion-fade', ms: 240 }]);
});

test('celular bem antigo nem baixa a cena: fica o quadro parado', async ({ page }) => {
  await comPlaca(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 1 }));
  await page.goto('/entrar');
  await page.fill('#login-email', EMAIL);
  await page.waitForTimeout(2500); // o tempo de a cena tentar montar
  await expect(page.locator('.aut-pagina canvas')).toHaveCount(0);
  await expect(page.locator('.aut-logo')).toBeVisible();
});

test('aparelho lento: o lençol para de se mexer e os passos trocam num fade', async ({ page }) => {
  await comPlaca(page);
  // Um quadro a cada 90 ms, como num celular que não dá conta.
  await page.addInitScript(() => {
    window.requestAnimationFrame = f => window.setTimeout(() => f(performance.now()), 90);
    window.cancelAnimationFrame = n => clearTimeout(n);
  });
  await page.goto('/entrar');
  await page.fill('#login-email', EMAIL);
  await expect(cena(page)).toHaveCount(1);
  await page.waitForTimeout(3500); // a chegada do lençol, já lenta
  await continueWithEmail(page);
  await expect(page.locator('#login-senha')).toBeFocused();
  await expect(page.locator('.aut-pagina[data-virando]')).toHaveCount(0);
  expect(await fades(page)).toEqual([{ nome: 'motion-fade', ms: 240 }]);
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page.locator('#login-email')).toHaveValue(EMAIL);
});

test('de noite as letras ficam claras; o sol vem do lugar de quem abre, sem pedir permissão', async ({ page }) => {
  await page.route('**/api/lugar', route => route.fulfill({ json: { lugar: { lat: -23.5, lon: -46.5 } } }));
  await page.clock.install({ time: new Date('2026-06-21T12:00:00-03:00') });
  await page.goto('/entrar');
  const html = page.locator('html');
  const letra = () => page.locator('.aut-pagina').evaluate(e => getComputedStyle(e).getPropertyValue('--c-ink').trim());
  await expect(html).toHaveAttribute('data-ceu', 'dia');
  expect(await letra()).toBe('30 18 8');
  // No inverno de São Paulo, às 18h30 já é noite.
  await page.clock.fastForward('06:30:00');
  await expect(html).toHaveAttribute('data-ceu', 'noite');
  expect(await letra()).toBe('243 235 225');
});

test('sair para a loja: o lençol é puxado, some da tela, e o login volta inteiro depois', async ({ page }) => {
  await comPlaca(page);
  await page.goto('/entrar');
  await expect(cena(page)).toHaveCount(1);
  await page.getByRole('link', { name: 'Voltar para a loja' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('[data-lencol]')).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL('/entrar');
  await expect(page.locator('#login-email')).toBeVisible();
  await expect(page.locator('.aut-pagina:visible')).not.toHaveAttribute('data-saindo', /.*/);
  await expect(page.locator('.aut-passo:visible')).toHaveCSS('opacity', '1');
  // O voltar do navegador também não deixa nada por cima da loja.
  await page.goBack().catch(() => null);
  await expect(page.locator('[data-lencol]')).toHaveCount(0);
});

test('entrar pela loja: o vento traz o lençol e o formulário fica pronto para usar', async ({ page }) => {
  await comPlaca(page);
  await page.goto('/');
  const entrar = page.locator('a[href="/entrar"]:visible').first();
  await entrar.hover();
  await entrar.click();
  await expect(page.locator('[data-lencol]')).toHaveCount(1);
  await expect(page).toHaveURL('/entrar');
  await expect(page.locator('[data-lencol]')).toHaveCount(0);
  await expect(cena(page)).toHaveCount(1);
  await expect(page.locator('.aut-passo:visible')).toHaveCSS('opacity', '1');
  await page.locator('#login-email').fill('fluxo@e2e.mikma');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.locator('#login-senha')).toBeVisible();
});

test('página que pede conta leva ao login com a mesma transição', async ({ page }) => {
  await comPlaca(page);
  await page.goto('/favoritos');
  await expect(page.locator('[data-lencol]')).toHaveCount(1);
  await expect(page).toHaveURL('/entrar');
  await expect(page.locator('[data-lencol]')).toHaveCount(0);
  await expect(page.locator('.aut-passo:visible')).toHaveCSS('opacity', '1');
  await page.locator('#login-email').fill('fluxo@e2e.mikma');
});

test('com menos movimento, a loja leva direto ao login, sem o lençol por cima', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => {
    const w = window as unknown as { lencois: number };
    w.lencois = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-lencol]')) w.lencois++;
    }).observe(document.body, { childList: true });
  });
  await page.locator('a[href="/entrar"]:visible').first().click();
  await expect(page).toHaveURL('/entrar');
  await expect(page.locator('#login-email')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { lencois: number }).lencois)).toBe(0);
});

test('em qualquer tamanho de janela a marca não encosta no formulário', async ({ page }) => {
  await page.goto('/entrar');
  await expect(page.locator('#login-email')).toBeVisible();
  for (const [width, height] of [
    [390, 844],
    [899, 900],
    [901, 917],
    [900, 760],
    [1024, 700],
    [1100, 1000],
    [1280, 800],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const marca = (await page.locator('.aut-etiqueta').boundingBox())!;
    const campo = (await page.locator('#login-email').boundingBox())!;
    const folga = Math.max(marca.x - (campo.x + campo.width), campo.y - (marca.y + marca.height));
    expect(folga, `${width}x${height}`).toBeGreaterThan(12);
  }
});
