import { test, expect, type Page } from '@playwright/test';

import { addToCart, continueWithEmail, login, prepare } from './helpers';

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

test('esqueci a senha recusado: fica na etapa com o motivo, sem dizer que mandou', async ({ page }) => {
  const wait = 'Aguarde 12 minutos antes de tentar novamente.';
  let refuse = true;
  await page.route('**/api/auth/send-reset', route =>
    refuse ? route.fulfill({ status: 429, json: { error: wait } }) : route.fulfill({ json: { ok: true } }),
  );
  await page.goto('/entrar?esqueci=1');
  await page.fill('#forgot-email', EMAIL);
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByRole('alert').filter({ hasText: wait })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Veja seu e-mail' })).toHaveCount(0);
  refuse = false;
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByRole('heading', { name: 'Veja seu e-mail' })).toBeVisible();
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

test('meus dados: não salva o CEP novo com a rua antiga enquanto busca o endereço', async ({ page }) => {
  await login(page, 'devolve@e2e.mikma', PASSWORD);
  let answer = () => {};
  const waiting = new Promise<void>(resolve => (answer = resolve));
  await page.route('https://viacep.com.br/**', async route => {
    await waiting;
    await route.fulfill({
      json: { logradouro: 'Rua XV de Novembro', bairro: 'Centro', localidade: 'Blumenau', uf: 'SC' },
    });
  });
  await page.goto('/perfil');
  await page.getByRole('button', { name: 'Editar endereço' }).click();
  await page.fill('#perfil-cep', '89010-001');
  const save = page.getByRole('button', { name: 'Salvar endereço' });
  await expect(save).toBeDisabled();
  await page.press('#perfil-cep', 'Enter');
  await expect(page.locator('#perfil-cep')).toBeVisible();
  answer();
  await expect(page.locator('#perfil-street')).toHaveValue('Rua XV de Novembro');
  await expect(save).toBeEnabled();
  // Celular colado com +55: fica o número certo.
  await page.fill('#perfil-phone', '+55 47 99999-0000');
  await expect(page.locator('#perfil-phone')).toHaveValue('(47) 99999-0000');
});

test('link do e-mail aberto sem sinal não vira "não vale": tenta o mesmo de novo', async ({ page }) => {
  await page.route('**/api/auth/reset-password?**', route => route.abort());
  await page.goto('/redefinir-senha?email=nina%40e2e.mikma&token=t');
  await expect(page.getByRole('heading', { name: 'Sem resposta.' })).toBeVisible();
  await expect(page.getByText('Este link já não')).toHaveCount(0);
  await page.unroute('**/api/auth/reset-password?**');
  await page.route('**/api/auth/reset-password?**', route => route.fulfill({ json: { ok: true } }));
  await page.getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(page.getByLabel('Nova senha', { exact: true })).toBeVisible();
});

test('meus dados sem sinal: salvar solta o botão e avisa', async ({ page }) => {
  await login(page, 'devolve@e2e.mikma', PASSWORD);
  await page.goto('/perfil');
  await expect(page.getByRole('button', { name: 'Editar endereço' })).toBeVisible();
  await page.route(/:8080\//, route => route.abort());
  const name = page.getByLabel('Nome completo');
  const before = await name.inputValue();
  await name.fill(`${before} Teste`);
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('Salvamos sozinhos quando o sinal voltar', { exact: false })).toBeVisible({
    timeout: 20_000,
  });
  // Descarta a gravação que ficou na fila: a conta é usada por outros testes.
  await page.goto('/produtos');
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      if (name?.startsWith('firestore')) indexedDB.deleteDatabase(name);
    }
  });
});
