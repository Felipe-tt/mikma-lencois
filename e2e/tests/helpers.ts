import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { expect, type Page, type BrowserContext } from '@playwright/test';

import { forgetPasskeys } from './db';

export const ABACATE = 'http://127.0.0.1:4010';
const WEBHOOK_SECRET = 'e2e_webhook_secret';

let visitors = 0;

/**
 * Aceite de cookies e tema fixo, para nenhum banner atrapalhar o clique.
 * Cada navegador de teste é um visitante com IP próprio, como chega pela
 * Cloudflare em produção: os limites por IP (10 logins em 15 minutos, por
 * exemplo) valem por pessoa, e a suíte inteira não esgota o de um IP só.
 */
export async function prepare(ctx: BrowserContext) {
  visitors = (visitors % 250) + 1;
  await ctx.setExtraHTTPHeaders({ 'x-mikma-edge': 'e2e-edge', 'cf-connecting-ip': `203.0.113.${visitors}` });
  await ctx.addInitScript(() => {
    localStorage.setItem(
      'mikma-cookie-consent',
      JSON.stringify({ necessary: true, analytics: false, date: new Date().toISOString() }),
    );
    localStorage.setItem('mikma-theme', 'light');
  });
}

/**
 * /entrar pede primeiro o e-mail e só depois a senha. Espera a página
 * hidratar (antes disso o clique não chega ao React) e toca em Continuar uma
 * vez só: se a tela pedir um segundo toque, a cliente também teria de dar, e
 * o teste falha.
 */
export async function continueWithEmail(page: Page) {
  await page.waitForFunction(() => {
    const campo = document.querySelector('#login-email');
    return !!campo && Object.keys(campo).some(k => k.startsWith('__reactProps'));
  });
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.locator('#login-senha')).toBeVisible();
}

export async function login(page: Page, email: string, password: string) {
  await page.goto('/entrar');
  await page.fill('#login-email', email);
  await continueWithEmail(page);
  await page.fill('#login-senha', password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL(u => !u.pathname.startsWith('/entrar'), { timeout: 30_000 });
}

/** Coloca um produto no carrinho pela página dele. */
export async function addToCart(page: Page, productId: string) {
  await page.goto(`/produtos/${productId}`);
  await page
    .getByRole('button', { name: /^Adicionar ao carrinho$/ })
    .first()
    .click();
  await page
    .getByText(/adicionado|no carrinho/i)
    .first()
    .waitFor();
}

/**
 * Abre o checkout e avança até o pagamento. Com dados e endereço já salvos
 * o checkout avança sozinho; clica em "Continuar" só enquanto aparecer.
 * Devolve o botão de pagar com PIX (no celular ele aparece no formulário e
 * na barra fixa: qualquer um serve).
 */
export async function goToPayment(page: Page) {
  await page.goto('/checkout');
  await page.getByRole('heading', { name: 'Finalizar compra' }).waitFor();
  const payPixButton = page.getByRole('button', { name: /Pagar .* com PIX/ }).first();
  for (let i = 0; i < 40 && !(await payPixButton.isVisible()); i++) {
    const next = page.getByRole('button', { name: /^Continuar para/ }).first();
    if (await next.isVisible()) await next.click({ timeout: 1_500 }).catch(() => {});
    else await page.waitForTimeout(500);
  }
  await payPixButton.waitFor();
  return payPixButton;
}

/** Cobranças criadas na AbacatePay simulada (a mais nova por último). */
export async function charges(): Promise<Array<{ id: string; status: string; externalId?: string; amount: number }>> {
  return (await (await fetch(`${ABACATE}/__e2e/charges`)).json()).data;
}

/** O PIX venceu na "AbacatePay" (a loja descobre ao consultar a cobrança). */
export async function expirePix(chargeId: string) {
  await fetch(`${ABACATE}/__e2e/expire?id=${chargeId}`, { method: 'POST' });
}

/** Simula o pagamento: marca paga na "AbacatePay" e manda o webhook assinado. */
export async function payPix(baseURL: string, chargeId: string, orderId: string, amount: number) {
  await fetch(`${ABACATE}/__e2e/pay?id=${chargeId}`, { method: 'POST' });
  const body = JSON.stringify({
    event: 'transparent.completed',
    devMode: false,
    data: { transparent: { id: chargeId, externalId: orderId, status: 'PAID', amount } },
  });
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('base64');
  return fetch(`${baseURL}/api/payment/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-abacatepay-signature': signature, 'x-mikma-edge': 'e2e-edge' },
    body,
  });
}

/** Manda um aviso assinado qualquer para o webhook de pagamento. */
export function signedWebhook(baseURL: string, event: string, data: Record<string, unknown>, devMode = false) {
  const body = JSON.stringify({ event, devMode, data });
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('base64');
  return fetch(`${baseURL}/api/payment/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-abacatepay-signature': signature, 'x-mikma-edge': 'e2e-edge' },
    body,
  });
}

/**
 * Autenticador virtual do Chromium (faz o papel do Face ID/digital) para
 * criar e usar passkey nos testes.
 */
export async function virtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}

type Authenticator = Awaited<ReturnType<typeof virtualAuthenticator>>;
const credentialsOf = async ({ cdp, authenticatorId }: Authenticator) =>
  (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
type VirtualCredential = Awaited<ReturnType<typeof credentialsOf>>[number];

/**
 * Passkey de cada conta da equipe, guardada entre os testes da rodada (num
 * arquivo: vale também depois que o Playwright troca o processo do teste,
 * numa falha). Criar passkey tem limite por conta (10 chamadas a cada 10
 * minutos em api/auth/passkey/register, e cada criação gasta duas: desafio e
 * conferência). Criando uma a cada login, a conta que vários testes usam
 * estourava o limite no meio da suíte e a tela mostrava "Muitas
 * tentativas". Com a chave guardada, o login seguinte só entra com ela.
 */
const passkeyFile = process.env.E2E_PASSKEYS;
const memoryPasskeys: Record<string, VirtualCredential> = {};
function savedPasskeys(): Record<string, VirtualCredential> {
  if (!passkeyFile) return memoryPasskeys;
  return existsSync(passkeyFile) ? JSON.parse(readFileSync(passkeyFile, 'utf8') || '{}') : {};
}
function savePasskey(email: string, credential: VirtualCredential) {
  if (!passkeyFile) memoryPasskeys[email] = credential;
  else writeFileSync(passkeyFile, JSON.stringify({ ...savedPasskeys(), [email]: credential }));
}

/** Estado da tela obrigatória da passkey: entrou, erro na tela ou esperando. */
async function mfaGateState(page: Page): Promise<string> {
  const steps = page.getByRole('list', { name: 'Etapas do acesso' });
  if ((await steps.count()) === 0) {
    const path = new URL(page.url()).pathname;
    return path.startsWith('/painel') ? 'entrou no painel' : `saiu do painel para ${path}`;
  }
  const error = steps.locator('xpath=..').getByRole('alert');
  if (await error.isVisible()) {
    return `erro na tela da passkey: ${(await error.innerText()).replace(/^!\s*/, '').trim()}`;
  }
  return 'esperando';
}

/**
 * Equipe entrando no painel: senha, e a tela obrigatória pede a passkey (a
 * segunda etapa que o painel e as regras exigem). Na primeira vez da conta
 * cria a passkey; depois entra com a que ficou guardada. Teste que apaga as
 * passkeys antes (forgetPasskeys) passa pela criação de novo.
 */
export async function staffLogin(page: Page, email: string, password: string) {
  const authenticator = await virtualAuthenticator(page);
  const saved = savedPasskeys()[email];
  if (!saved) await forgetPasskeys(email);
  await login(page, email, password);
  await page.goto('/painel');
  const enter = page.getByRole('button', { name: /Criar passkey e entrar|Entrar com minha passkey/ });
  await enter.waitFor();
  // A chave guardada entra no aparelho só agora: antes, o preenchimento
  // automático da tela de entrar usava a passkey sozinho e o login com
  // senha (o que o teste quer) às vezes nem acontecia.
  if (saved) {
    await authenticator.cdp.send('WebAuthn.addCredential', {
      authenticatorId: authenticator.authenticatorId,
      credential: saved,
    });
  }
  await enter.click();
  // O texto do botão muda enquanto espera o aparelho: o sinal de que entrou
  // é a tela obrigatória (com as etapas do acesso) sumir. Erro na tela
  // (limite, passkey recusada) para na hora, com o texto no relatório.
  let state = 'esperando';
  await expect
    .poll(async () => (state = await mfaGateState(page)), { timeout: 30_000, message: 'tela da passkey da equipe' })
    .not.toBe('esperando');
  expect(state, 'tela da passkey da equipe').toBe('entrou no painel');
  // A chave em uso agora: a criada neste login, ou a guardada.
  const credentials = await credentialsOf(authenticator);
  const current = credentials.find(c => c.credentialId !== saved?.credentialId) ?? credentials[0];
  if (current) savePasskey(email, current);
}
