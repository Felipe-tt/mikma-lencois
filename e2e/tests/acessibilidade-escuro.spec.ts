import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { prepare } from './helpers';

/**
 * As páginas da loja de acessibilidade.spec.ts no tema escuro: cores que
 * passam no claro podem não passar no escuro (contraste do axe).
 */
const AXE = readFileSync(`${process.cwd()}/node_modules/axe-core/axe.min.js`, 'utf8');
const PAGES = ['/', '/produtos', '/produtos/p1', '/produtos/p3', '/carrinho', '/checkout', '/sobre', '/privacidade', '/termos', '/trocas-e-devolucoes', '/guia-de-tamanhos', '/entrar', '/cadastro', '/politica-de-cookies',
  `/confirmar-login?email=alguem%40e2e.mikma&token=${'t'.repeat(43)}`];

test.beforeEach(async ({ context }) => {
  await prepare(context);
  // Depois do prepare (que fixa o claro): este script roda por último e vale.
  await context.addInitScript(() => localStorage.setItem('mikma-theme', 'dark'));
});

test('páginas da loja acessíveis no tema escuro', async ({ page }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  for (const path of PAGES) {
    await page.goto(path, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    if (!(await page.evaluate(() => document.documentElement.classList.contains('dark')))) problems.push(`${path} não abriu no tema escuro`);
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      // @ts-expect-error axe vem do script acima
      const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } });
      return r.violations.map((v: { id: string; impact: string; help: string; nodes: { target: string[] }[] }) =>
        `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | ')})`);
    });
    for (const v of violations) problems.push(`${path} ${v}`);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
