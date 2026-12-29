import { test, expect, type Page } from '@playwright/test';

import { addToCart, continueWithEmail, prepare } from './helpers';

/**
 * Entrar e criar conta começam pelo e-mail. Depois vem a senha ou "criar
 * conta com este e-mail": a tela é a mesma tenha o e-mail conta ou não
 * (ninguém descobre por aqui quem é cliente).
 */
const EMAIL = 'fluxo@e2e.mikma';
const PASSWORD = 'senha-e2e-123';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

/** O passo da senha, igual para e-mail com conta e sem conta. */
async function expectPasswordStep(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: 'Digite sua senha.' })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.locator('#login-senha')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Criar conta com este e-mail' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Esqueci minha senha' })).toBeVisible();
}

test('e-mail com conta: a senha entra e volta para a loja', async ({ page }) => {
  await page.goto('/entrar');
  await expect(page.locator('#login-email')).toBeFocused();
  await expect(page.locator('#login-email')).toHaveAttribute('autocomplete', 'username webauthn');
  await page.fill('#login-email', EMAIL);
  await continueWithEmail(page);
  await expectPasswordStep(page, EMAIL);
  await page.fill('#login-senha', PASSWORD);
  // Direto para a loja: nenhuma tela aparece e some no caminho.
  await page.evaluate(() => {
    const w = window as Window & { passos?: string[] };
    w.passos = [];
    const pagina = document.querySelector<HTMLElement>('.aut-pagina')!;
    new MutationObserver(() => w.passos!.push(pagina.dataset.passo ?? '')).observe(pagina, {
      attributeFilter: ['data-passo'],
    });
  });
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(u => !u.pathname.startsWith('/entrar'), { timeout: 30_000 });
  expect(await page.evaluate(() => (window as Window & { passos?: string[] }).passos)).toEqual([]);
});

test('conta criada: as boas-vindas ficam até a pessoa tocar no botão', async ({ page }) => {
  await page.route('**/api/auth/register', route => route.fulfill({ json: { ok: true, ticket: 't' } }));
  await page.goto(`/cadastro?step=password&email=${encodeURIComponent(EMAIL)}&token=t`);
  await page.fill('#cad-senha', PASSWORD);
  await page.locator('label:has(#cad-lgpd) .aut-caixa').click();
  await page.getByRole('button', { name: 'Criar minha conta' }).click();
  await expect(page.getByRole('heading', { name: 'Boas-vindas à Mikma, Rita.' })).toBeFocused();
  await page.waitForTimeout(5000);
  await expect(page.getByRole('heading', { name: 'Boas-vindas à Mikma, Rita.' })).toBeVisible();
  await page.getByRole('button', { name: 'Ir para a loja' }).click();
  await page.waitForURL(u => u.pathname === '/');
});

test('e-mail sem conta: mesma tela da senha, e dali cria a conta só com o nome', async ({ page }) => {
  const sent: unknown[] = [];
  await page.route('**/api/auth/send-verification', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/entrar');
  await page.fill('#login-email', 'nova.cliente@e2e.mikma');
  await continueWithEmail(page);
  await expectPasswordStep(page, 'nova.cliente@e2e.mikma');

  await page.getByRole('button', { name: 'Criar conta com este e-mail' }).click();
  await expect(page.locator('#cad-nome')).toBeFocused();
  // Só o nome: o e-mail já veio, e telefone e CPF ficam para o checkout.
  await expect(page.locator('#cad-email')).toHaveCount(0);
  await expect(page.locator('input[autocomplete="tel"], input[inputmode="numeric"]')).toHaveCount(0);
  await page.fill('#cad-nome', 'Clara Nunes');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Veja seu e-mail.' })).toBeFocused();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ name: 'Clara Nunes', email: 'nova.cliente@e2e.mikma' });
  expect(sent[0]).not.toHaveProperty('phone');
  expect(sent[0]).not.toHaveProperty('cpf');

  // "Usar outro e-mail" volta ao primeiro passo, com o que foi digitado.
  await page.getByRole('button', { name: 'Usar outro e-mail' }).click();
  await expect(page.locator('#login-email')).toHaveValue('nova.cliente@e2e.mikma');
});

test('volta do link do cadastro: uma senha só, sem telefone nem CPF', async ({ page }) => {
  await page.goto('/cadastro?step=password&email=nova.cliente%40e2e.mikma&token=t');
  await expect(page.getByRole('heading', { name: 'Agora, sua senha.' })).toBeVisible();
  await expect(page.locator('#cad-senha')).toBeFocused();
  await expect(page.locator('input[type=password]')).toHaveCount(1);
  await expect(page.locator('input[autocomplete="tel"], input[inputmode="numeric"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Criar minha conta' })).toBeVisible();
});

test('erro de digitação no domínio: o primeiro Continuar sugere, o toque corrige', async ({ page }) => {
  await page.goto('/entrar');
  await page.fill('#login-email', 'rita@gmail.con');
  const suggestion = page.getByRole('button', { name: 'rita@gmail.com' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Continuar', exact: true }).click({ timeout: 2_000 });
    await expect(suggestion).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.locator('#login-senha')).toHaveCount(0);
  await suggestion.click();
  await expect(page.locator('#login-email')).toHaveValue('rita@gmail.com');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expectPasswordStep(page, 'rita@gmail.com');
});

test('vindo do carrinho: diz por que entrar e oferece comprar sem conta', async ({ page }) => {
  await addToCart(page, 'p2');
  await page.goto('/carrinho');
  await page.getByRole('button', { name: 'Entre e seus itens vão junto' }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await expect(page.getByText('Entre para ver seu carrinho.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Comprar sem cadastro' })).toHaveAttribute('href', '/carrinho');
});

test('?esqueci=1 abre direto no "Esqueceu a senha?" e o Voltar leva ao e-mail', async ({ page }) => {
  await page.route('**/api/auth/send-reset', route => route.fulfill({ json: { ok: true } }));
  await page.goto('/entrar?esqueci=1');
  await expect(page.getByRole('heading', { name: 'Esqueceu a senha?' })).toBeVisible();
  // O passo 1 não aparece nem por um instante antes do passo certo.
  await expect(page.locator('#login-email')).toHaveCount(0);
  await page.fill('#forgot-email', EMAIL);
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByRole('heading', { name: 'Veja seu e-mail' })).toBeFocused();
  // Resposta neutra e espera de 60 s para reenviar.
  await expect(page.getByRole('button', { name: /Reenviar link em \d+ s/ })).toBeVisible();
  await page.getByRole('button', { name: 'Voltar para entrar' }).click();
  await expectPasswordStep(page, EMAIL);
});

test('celular pequeno: o campo e o botão de cada passo aparecem sem rolar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/entrar');
  const inView = async (field: string) => {
    await expect(page.locator(field)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.aut-forma form [type=submit]')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
  };
  await inView('#login-email');
  await page.fill('#login-email', 'nova.cliente@e2e.mikma');
  await continueWithEmail(page);
  await inView('#login-senha');
  await page.getByRole('button', { name: 'Criar conta com este e-mail' }).click();
  await inView('#cad-nome');
  await page.goto('/cadastro?step=password&email=nova.cliente%40e2e.mikma&token=t');
  await inView('#cad-senha');
});

test.describe('com movimento reduzido', () => {
  test.use({ reducedMotion: 'reduce' });

  test('os passos trocam sem deslizar: no máximo um esmaecer curto', async ({ page }) => {
    await page.goto('/entrar');
    await page.fill('#login-email', EMAIL);
    await continueWithEmail(page);
    const longest = await page.evaluate(() =>
      Math.max(
        0,
        ...document
          .getAnimations()
          .map(a => a.effect?.getComputedTiming().duration)
          .map(d => (typeof d === 'number' ? d : 0)),
      ),
    );
    expect(longest).toBeLessThanOrEqual(220);
    await expect(page.locator('#login-senha')).toBeFocused();
    await page.getByRole('button', { name: 'Voltar', exact: true }).click();
    await expect(page.locator('#login-email')).toHaveValue(EMAIL);
  });
});
