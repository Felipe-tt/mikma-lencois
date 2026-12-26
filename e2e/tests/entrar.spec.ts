import { createHash } from 'node:crypto';

import { test, expect, type APIRequestContext } from '@playwright/test';

import { db, forgetTrustedLogins } from './db';
import { login, prepare } from './helpers';

/**
 * Senha vazada não abre o CPF. O Firebase Auth aceita a senha direto, com a
 * chave pública do site, pulando reCAPTCHA, limites e a confirmação por
 * e-mail da senha vazada. CPF, exportar e apagar a conta só valem para o
 * login que passou pela checagem do site (lib/auth/loginTicket.ts).
 */
const EMAIL = 'seguro@e2e.mikma';
const PASSWORD = 'senha-e2e-123';
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099'}`;

let ip = 0;
/** Cada chamada como um visitante com IP próprio (os limites são por IP). */
const visitor = () => ({ 'x-mikma-edge': 'e2e-edge', 'cf-connecting-ip': `198.51.100.${++ip}` });

/** Entra direto no Firebase Auth (emulador), sem passar pelo site. */
async function directSignIn(request: APIRequestContext, password = PASSWORD, email = EMAIL): Promise<string> {
  const res = await request.post(
    `${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=e2e-fake-api-key`,
    {
      data: { email, password, returnSecureToken: true },
    },
  );
  expect(res.ok()).toBe(true);
  return (await res.json()).idToken;
}

const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'}/v1/projects/${process.env.GCLOUD_PROJECT || 'demo-mikma'}/databases/(default)/documents`;
const uidOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).user_id as string;
/** Lê o próprio perfil (com endereço) direto no Firestore, como o SDK do navegador faz. */
const readProfile = (request: APIRequestContext, token: string) =>
  request.get(`${FIRESTORE}/users/${uidOf(token)}`, { headers: { Authorization: `Bearer ${token}` } });

const bearer = (token: string) => ({ ...visitor(), Authorization: `Bearer ${token}` });

// Cada teste começa sem login confiável da conta (ver forgetTrustedLogins).
test.beforeEach(async () => {
  await forgetTrustedLogins(EMAIL);
});

test('senha usada direto no Firebase não abre CPF, exportar nem apagar a conta', async ({ request }) => {
  const token = await directSignIn(request);
  expect((await request.post('/api/auth/trust', { headers: bearer(token) })).ok()).toBe(true);
  for (const [method, path] of [
    ['GET', '/api/user/pii'],
    ['GET', '/api/user/export'],
    ['DELETE', '/api/user/delete'],
  ] as const) {
    const res = await request.fetch(path, { method, headers: bearer(token) });
    expect(res.status(), `${method} ${path}`).toBe(403);
    expect((await res.json()).code).toBe('login_check');
  }
});

test('senha usada direto no Firebase não troca CPF e telefone, não mexe nos pedidos, não compra nem avalia', async ({
  request,
}) => {
  const token = await directSignIn(request);
  expect(await (await request.post('/api/auth/trust', { headers: bearer(token) })).json()).toEqual({ trusted: false });
  const profile = db().collection('users').doc(uidOf(token));
  const before = (await profile.get()).data();
  // A recusa vem antes de procurar o pedido: o id não importa.
  const calls: Array<[string, string, object?]> = [
    ['PUT', '/api/user/pii', { phone: '(47) 99999-0000', cpf: '529.982.247-25' }],
    ['POST', '/api/orders/qualquer/cancel'],
    ['POST', '/api/orders/qualquer/desistir'],
    ['DELETE', '/api/orders/qualquer/desistir'],
    ['POST', '/api/orders/qualquer/confirm-received'],
    ['POST', '/api/orders/qualquer/troca', { type: 'troca' }],
    ['POST', '/api/orders/qualquer/troca/cotacao', {}],
    ['POST', '/api/orders/qualquer/regenerate-pix'],
    ['POST', '/api/payment/create-pix', {}],
    ['POST', '/api/payment/create-checkout', {}],
    ['POST', '/api/reviews', { orderId: 'qualquer', productId: 'qualquer', rating: 1, comment: 'avaliação falsa' }],
  ];
  for (const [method, path, data] of calls) {
    const res = await request.fetch(path, { method, headers: bearer(token), ...(data ? { data } : {}) });
    expect(res.status(), `${method} ${path}`).toBe(403);
    expect((await res.json()).code, `${method} ${path}`).toBe('login_check');
  }
  // CPF e telefone da conta seguem os mesmos.
  expect((await profile.get()).data()).toEqual(before);
});

test('senha usada direto no Firebase não lê endereço pelo Firestore', async ({ request }) => {
  const token = await directSignIn(request);
  expect((await readProfile(request, token)).status()).toBe(403);
});

test('ticket tirado com senha errada não vale para a senha certa', async ({ request }) => {
  const pre = await request.post('/api/auth/login', {
    headers: visitor(),
    data: { email: EMAIL, password: 'outra-senha-qualquer' },
  });
  expect(pre.status()).toBe(400);
  const token = await directSignIn(request);
  expect(await (await request.post('/api/auth/trust', { headers: bearer(token) })).json()).toEqual({ trusted: false });
  expect((await request.get('/api/user/pii', { headers: bearer(token) })).status()).toBe(403);
});

test('login que passou pela checagem do site abre o CPF', async ({ request }) => {
  const pre = await (
    await request.post('/api/auth/login', { headers: visitor(), data: { email: EMAIL, password: PASSWORD } })
  ).json();
  expect(pre).toEqual({ ok: true, ticket: expect.any(String) });
  const token = await directSignIn(request);
  expect(
    await (await request.post('/api/auth/trust', { headers: bearer(token), data: { ticket: pre.ticket } })).json(),
  ).toEqual({ trusted: true });
  const pii = await request.get('/api/user/pii', { headers: bearer(token) });
  expect(pii.status()).toBe(200);
  expect((await pii.json()).cpf).toBe('31870459601');
  expect((await readProfile(request, token)).status()).toBe(200);
});

test('sair de todos os aparelhos corta na hora quem lia o endereço direto no banco', async ({ request }) => {
  const ACCOUNT = 'sair-todos@e2e.mikma';
  await forgetTrustedLogins(ACCOUNT);
  // Alguém entrou pela checagem do site com a senha da conta e lê o perfil, com endereço.
  const pre = await (
    await request.post('/api/auth/login', { headers: visitor(), data: { email: ACCOUNT, password: PASSWORD } })
  ).json();
  const other = await directSignIn(request, PASSWORD, ACCOUNT);
  expect(
    await (await request.post('/api/auth/trust', { headers: bearer(other), data: { ticket: pre.ticket } })).json(),
  ).toEqual({ trusted: true });
  const before = await readProfile(request, other);
  expect(before.status()).toBe(200);
  expect(JSON.stringify(await before.json())).toContain('Avenida Paulista');
  // A dona, no aparelho dela, sai de todos. O Firebase marca a revogação em
  // segundos: ela cai depois do segundo em que o outro entrou, como na vida real.
  await new Promise(r => setTimeout(r, 1100));
  const owner = await directSignIn(request, PASSWORD, ACCOUNT);
  expect((await request.post('/api/auth/revoke-sessions', { headers: bearer(owner) })).ok()).toBe(true);
  // O token do outro aparelho só vence em até 1 hora, mas o banco já recusa,
  // e as rotas da API também (token revogado).
  expect((await readProfile(request, other)).status()).toBe(403);
  expect((await request.get('/api/user/pii', { headers: bearer(other) })).status()).toBe(401);
});

test('link de confirmação do cadastro: token errado conta tentativa e não confirma; o certo confirma', async ({
  request,
}) => {
  const ACCOUNT = 'cadastro-link@e2e.mikma';
  const ref = db().collection('email_verifications').doc(ACCOUNT);
  const token = 'v'.repeat(43);
  await ref.set({
    email: ACCOUNT,
    name: 'Nina Prado',
    token,
    expiresAt: Date.now() + 15 * 60_000,
    attempts: 0,
    verified: false,
    createdAt: new Date().toISOString(),
  });
  try {
    // Mesmo tamanho, só a última letra diferente.
    const wrong = await request.post('/api/auth/verify-code', {
      headers: visitor(),
      data: { email: ACCOUNT, token: 'v'.repeat(42) + 'w' },
    });
    expect(wrong.status()).toBe(400);
    expect((await ref.get()).get('attempts')).toBe(1);
    expect((await ref.get()).get('verified')).toBe(false);
    const ok = await request.post('/api/auth/verify-code', { headers: visitor(), data: { email: ACCOUNT, token } });
    expect(await ok.json()).toEqual({ ok: true, name: 'Nina Prado' });
    expect((await ref.get()).get('verified')).toBe(true);
  } finally {
    await ref.delete();
  }
});

test('entrando pela tela, o perfil mostra o CPF', async ({ page }) => {
  await prepare(page.context());
  await login(page, EMAIL, PASSWORD);
  await page.goto('/perfil');
  await expect(page.getByText('***.704.596-**')).toBeVisible();
});

test('ticket da dona da conta não serve para quem entra direto com a senha', async ({ request }) => {
  // A dona passa pela checagem; o ticket fica no navegador dela.
  const owner = await (
    await request.post('/api/auth/login', { headers: visitor(), data: { email: EMAIL, password: PASSWORD } })
  ).json();
  // Quem tem a senha entra direto e tenta trocar sem o ticket, ou com um inventado.
  const intruder = await directSignIn(request);
  expect(await (await request.post('/api/auth/trust', { headers: bearer(intruder) })).json()).toEqual({
    trusted: false,
  });
  expect(
    await (
      await request.post('/api/auth/trust', { headers: bearer(intruder), data: { ticket: 'A'.repeat(43) } })
    ).json(),
  ).toEqual({ trusted: false });
  expect((await request.get('/api/user/pii', { headers: bearer(intruder) })).status()).toBe(403);
  // A dona, com o ticket dela, entra normalmente.
  const hers = await directSignIn(request);
  expect(
    await (await request.post('/api/auth/trust', { headers: bearer(hers), data: { ticket: owner.ticket } })).json(),
  ).toEqual({ trusted: true });
});

test('senha usada direto no Firebase não cria, não vê nem apaga passkey', async ({ request }) => {
  // Entrar com passkey vale como login confiável: cadastrar uma com a senha
  // vazada pularia a checagem do site.
  const intruder = await directSignIn(request);
  for (const [method, path, data] of [
    ['POST', '/api/auth/passkey/register', { step: 'options' }],
    ['GET', '/api/auth/passkey', undefined],
    ['DELETE', `/api/auth/passkey?id=${'a'.repeat(20)}`, undefined],
  ] as const) {
    const res = await request.fetch(path, { method, headers: bearer(intruder), data });
    expect(res.status(), `${method} ${path}`).toBe(403);
    expect((await res.json()).code).toBe('login_check');
  }
  // Quem passou pela checagem do site cria normalmente (recebe o desafio do aparelho).
  const owner = await (
    await request.post('/api/auth/login', { headers: visitor(), data: { email: EMAIL, password: PASSWORD } })
  ).json();
  const hers = await directSignIn(request);
  expect(
    await (await request.post('/api/auth/trust', { headers: bearer(hers), data: { ticket: owner.ticket } })).json(),
  ).toEqual({ trusted: true });
  const options = await request.post('/api/auth/passkey/register', {
    headers: bearer(hers),
    data: { step: 'options' },
  });
  expect(options.status()).toBe(200);
  expect((await options.json()).challengeId).toEqual(expect.any(String));
});

test('confirmação por e-mail: o andamento e a entrada são só da aba que pediu', async ({ request }) => {
  const challenge = 'c'.repeat(43);
  const linkToken = 'l'.repeat(43);
  await db()
    .collection('login_challenges')
    .doc(EMAIL)
    .set({
      email: EMAIL,
      token: linkToken,
      challengeHash: createHash('sha256').update(challenge).digest('hex'),
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
      confirmed: false,
      ip: 'x',
      createdAt: new Date().toISOString(),
    });
  const status = async (c?: string) =>
    (
      await (
        await request.get(
          `/api/auth/login-challenge-status?email=${encodeURIComponent(EMAIL)}${c ? `&challenge=${c}` : ''}`,
          { headers: visitor() },
        )
      ).json()
    ).confirmed;
  // A dona clica no link do e-mail.
  expect(
    (
      await request.post('/api/auth/login-confirm-challenge', {
        headers: visitor(),
        data: { email: EMAIL, token: linkToken },
      })
    ).ok(),
  ).toBe(true);
  // Quem só sabe o e-mail não descobre que ela confirmou; a aba que pediu, sim.
  expect(await status()).toBe(false);
  expect(await status('d'.repeat(43))).toBe(false);
  expect(await status(challenge)).toBe(true);
  // E é a aba que pediu que entra com o login confiável (o id do desafio vira o ticket).
  const intruder = await directSignIn(request);
  expect(await (await request.post('/api/auth/trust', { headers: bearer(intruder) })).json()).toEqual({
    trusted: false,
  });
  const tab = await directSignIn(request);
  expect(
    await (await request.post('/api/auth/trust', { headers: bearer(tab), data: { ticket: challenge } })).json(),
  ).toEqual({ trusted: true });
  await db().collection('login_challenges').doc(EMAIL).delete();
});

/** Desafio de confirmação por e-mail já com a senha conferida (o que o login grava). */
async function seedChallenge(challenge: string, linkToken: string) {
  await db()
    .collection('login_challenges')
    .doc(EMAIL)
    .set({
      email: EMAIL,
      token: linkToken,
      challengeHash: createHash('sha256').update(challenge).digest('hex'),
      expiresAt: Date.now() + 10 * 60_000,
      attempts: 0,
      confirmed: false,
      ip: 'x',
      createdAt: new Date().toISOString(),
    });
}
const challengeStatus = async (request: APIRequestContext, challenge: string) =>
  (
    await request.get(`/api/auth/login-challenge-status?email=${encodeURIComponent(EMAIL)}&challenge=${challenge}`, {
      headers: visitor(),
    })
  ).json();
const confirmLink = (linkToken: string, extra = '') =>
  `/confirmar-login?email=${encodeURIComponent(EMAIL)}&token=${linkToken}${extra}`;

test('link de confirmação de login: abrir não confirma, só o clique em "Sim, fui eu"', async ({ page, request }) => {
  await prepare(page.context());
  const challenge = 'e'.repeat(43);
  const linkToken = 'f'.repeat(43);
  await seedChallenge(challenge, linkToken);
  // Token errado não apaga o desafio (antes, 10 erros com o e-mail dela invalidavam o link).
  for (let i = 0; i < 10; i++) {
    const res = await request.post('/api/auth/login-confirm-challenge', {
      headers: visitor(),
      data: { email: EMAIL, token: 'z'.repeat(43) },
    });
    expect(res.status()).toBe(400);
  }
  // Antivírus de e-mail abre o link sozinho: só abrir não pode confirmar.
  await page.goto(confirmLink(linkToken));
  await expect(page.getByRole('heading', { name: 'Foi você que tentou entrar?' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await challengeStatus(request, challenge)).toEqual({ confirmed: false });
  await page.getByRole('button', { name: 'Sim, fui eu' }).click();
  // Os botões somem: o foco vai para o resultado, não cai no <body>.
  await expect(page.getByRole('heading', { name: 'Login confirmado!' })).toBeFocused();
  expect(await challengeStatus(request, challenge)).toEqual({ confirmed: true });
  await db().collection('login_challenges').doc(EMAIL).delete();
  await db().collection('login_tickets').doc(createHash('sha256').update(challenge).digest('hex')).delete();
});

test('link de confirmação que não vale mais: o foco vai para o erro e o próximo passo', async ({ page }) => {
  await prepare(page.context());
  await db().collection('login_challenges').doc(EMAIL).delete();
  await page.goto(confirmLink('k'.repeat(43)));
  await page.getByRole('button', { name: 'Sim, fui eu' }).click();
  const title = page.getByRole('heading', { name: 'Não foi possível concluir' });
  await expect(title).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Voltar para o login' })).toBeFocused();
});

test('"Não fui eu" bloqueia a tentativa e já leva a criar senha nova', async ({ page, request }) => {
  await prepare(page.context());
  const challenge = 'g'.repeat(43);
  const linkToken = 'h'.repeat(43);
  await seedChallenge(challenge, linkToken);
  await page.goto(confirmLink(linkToken, '&acao=negar'));
  await expect(page.getByRole('heading', { name: 'Bloquear esta tentativa?' })).toBeVisible();
  await page.getByRole('button', { name: 'Bloquear e criar senha nova' }).click();
  await expect(page.getByRole('heading', { name: 'Tentativa bloqueada' })).toBeFocused();
  // A aba que esperava fica sabendo e não entra; o link não confirma mais.
  expect(await challengeStatus(request, challenge)).toEqual({ confirmed: false, denied: true });
  const after = await request.post('/api/auth/login-confirm-challenge', {
    headers: visitor(),
    data: { email: EMAIL, token: linkToken },
  });
  expect(after.status()).toBe(400);
  expect((await after.json()).error).toContain('bloqueada');
  // Quem tentou entrar sabe a senha: o botão abre a tela de senha nova com um link válido.
  await page.getByRole('link', { name: 'Criar senha nova' }).click();
  await expect(page).toHaveURL(/\/redefinir-senha\?email=/);
  await expect(page.getByLabel('Nova senha', { exact: true })).toBeVisible();
  await db().collection('login_challenges').doc(EMAIL).delete();
  await db().collection('password_resets').doc(EMAIL).delete();
});

test('login que perdeu a confiança mostra o aviso e leva para entrar de novo', async ({ page }) => {
  await prepare(page.context());
  await login(page, EMAIL, PASSWORD);
  await page.goto('/perfil');
  await expect(page.getByText('***.704.596-**')).toBeVisible();
  await expect(page.getByText('Por segurança, entre de novo')).toHaveCount(0);
  // Como um login com a senha usada direto no Firebase: sem o registro de confiança.
  const uid = (await db().collection('users').where('email', '==', EMAIL).limit(1).get()).docs[0].id;
  const trusted = await db().collection('trusted_logins').where('uid', '==', uid).get();
  await Promise.all(trusted.docs.map(d => d.ref.delete()));
  await page.evaluate(() =>
    Object.keys(localStorage)
      .filter(k => k.startsWith('mikma-trust:'))
      .forEach(k => localStorage.removeItem(k)),
  );
  await page.reload();
  await expect(page.getByText('Por segurança, entre de novo na sua conta')).toBeVisible();
  await page.getByRole('button', { name: 'Entrar de novo' }).click();
  await page.waitForURL(u => u.pathname === '/entrar');
});

test('monitor: o servidor consegue conferir senha no Firebase', async ({ request }) => {
  // É o que scripts/site-health.mjs confere no site publicado depois de cada deploy.
  const headers = { 'x-cron-secret': 'e2e_cron_secret_0123456789' };
  expect((await (await request.get('/api/cron/health?login=1', { headers })).json()).login).toBe(true);
  // O monitor de minutos (Cloudflare) não passa o parâmetro e não chama o Firebase.
  expect(await (await request.get('/api/cron/health', { headers })).json()).not.toHaveProperty('login');
});
