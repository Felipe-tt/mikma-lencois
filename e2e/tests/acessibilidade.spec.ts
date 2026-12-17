import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { prepare, staffLogin } from './helpers';
import { db, forgetPasskeys } from './db';

/**
 * Acessibilidade (axe, WCAG 2.1 A/AA e boas práticas) e erros nas páginas
 * principais da loja e do painel: nenhum erro de JavaScript, de CSP (aparece
 * no console) nem resposta 4xx/5xx do próprio site.
 */
const AXE = readFileSync(`${process.cwd()}/node_modules/axe-core/axe.min.js`, 'utf8');
const PAGES = ['/', '/produtos', '/produtos/p1', '/produtos/p3', '/carrinho', '/checkout', '/sobre', '/privacidade', '/termos', '/trocas-e-devolucoes', '/guia-de-tamanhos', '/entrar', '/cadastro', '/politica-de-cookies',
  // Página do link do e-mail de confirmação de login (pergunta "Foi você?").
  `/confirmar-login?email=alguem%40e2e.mikma&token=${'t'.repeat(43)}`];

/** Pedido só deste teste (apagado no fim), para abrir o detalhe no painel. */
const PEDIDO = 'e2e-acessibilidade';
const PAINEL = ['/painel', '/painel/pedidos', `/painel/pedidos/${PEDIDO}`, '/painel/produtos', '/painel/produtos/p1', '/painel/produtos/novo',
  '/painel/estoque', '/painel/estoque/pecas', '/painel/estoque/historico', '/painel/cupons', '/painel/trocas', '/painel/mensagens',
  '/painel/relatorios', '/painel/configuracoes', '/painel/avaliacoes', '/painel/manutencao', '/painel/seguranca'];

test.beforeEach(async ({ context }) => { await prepare(context); });

/** Visita cada página e devolve os problemas: violações do axe e erros. */
async function check(page: Page, baseURL: string, paths: string[], wait: number) {
  const problems: string[] = [];
  let current = '';
  page.on('console', m => { if (m.type() === 'error') problems.push(`${current} [console] ${m.text().slice(0, 200)}`); });
  page.on('pageerror', e => problems.push(`${current} [js] ${String(e).slice(0, 200)}`));
  page.on('response', r => {
    if (r.status() >= 400 && r.url().startsWith(baseURL) && !r.url().includes('/api/app-check')) problems.push(`${current} [http ${r.status()}] ${r.url().replace(baseURL, '')}`);
  });
  for (const path of paths) {
    current = path;
    await page.goto(path, { waitUntil: 'load' });
    await page.waitForTimeout(wait);
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      // @ts-expect-error axe vem do script acima
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } });
      return r.violations.map((v: { id: string; impact: string; help: string; nodes: { target: string[] }[] }) =>
        `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | ')})`);
    });
    for (const v of violations) problems.push(`${path} ${v}`);
  }
  return problems;
}

test('páginas da loja acessíveis e sem erro', async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const problems = await check(page, baseURL!, PAGES, 1500);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('telas do painel acessíveis e sem erro', async ({ page, baseURL }) => {
  test.setTimeout(300_000);
  const now = new Date().toISOString();
  const cliente = await db().collection('users').where('email', '==', 'cliente@e2e.mikma').limit(1).get();
  await db().collection('orders').doc(PEDIDO).set({
    userId: cliente.docs[0].id, customerName: 'Maria Souza', customerEmail: 'cliente@e2e.mikma',
    status: 'paid', totalCents: 18990, createdAt: now, updatedAt: now,
    items: [{ productId: 'p1', productName: 'Lençol Casal Malha Branco', sku: 'p1_v1', quantity: 1, unitPrice: 18990, image: '/hero-mikma.jpg',
      variant: { id: 'v1', size: 'casal', fabric: 'Malha', color: '#F5F1EA', colorName: 'Branco' } }],
    payment: { method: 'pix', txId: 'e2e-acessibilidade-tx', paidAt: now },
    delivery: { carrier: 'correios_pac', priceCents: 0, estimatedDays: 5 },
    address: { cep: '89010000', street: 'Rua XV de Novembro', number: '100', neighborhood: 'Centro', city: 'Blumenau', state: 'SC' },
    timeline: [{ status: 'created', at: now }, { status: 'paid', at: now }],
  });
  try {
    // A passkey que outro teste criou não está neste navegador.
    await forgetPasskeys('equipe1@e2e.mikma');
    await staffLogin(page, 'equipe1@e2e.mikma', 'senha-e2e-123');
    // Com login, o Firestore mantém a conexão aberta: espera fixa, sem "rede parada".
    const problems = await check(page, baseURL!, PAINEL, 2500);
    expect(problems, problems.join('\n')).toEqual([]);
  } finally {
    await db().recursiveDelete(db().collection('orders').doc(PEDIDO));
  }
});
