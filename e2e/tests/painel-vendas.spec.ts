import { readFileSync } from 'node:fs';

import { test, expect } from '@playwright/test';

import { prepare, staffLogin } from './helpers';
import { deleteSales, seedSales, monthTotalsInDb } from './vendas';

/**
 * Vendas no Início do painel com muitos pedidos pagos em vários meses: o
 * total do mês bate com o banco, as setas andam pelos meses, o ano abre e
 * cada mês do ano abre o mês, o gráfico responde às setas do teclado e a
 * tela cheia passa no axe nos dois temas.
 */
const AXE = readFileSync(`${process.cwd()}/node_modules/axe-core/axe.min.js`, 'utf8');
const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const todayBr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const reais = (c: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100).replace(/\s/g, ' ');

test.beforeAll(async () => {
  await deleteSales();
  await seedSales('muitas');
});
test.afterAll(async () => {
  await deleteSales();
});

test.beforeEach(async ({ context }) => {
  await prepare(context);
  // O tema escuro entra pelo sessionStorage, depois do claro fixo do prepare.
  await context.addInitScript(() => {
    const t = sessionStorage.getItem('e2e-tema');
    if (t) localStorage.setItem('mikma-theme', t);
  });
});

test('Início mostra as vendas do mês, anda pelos meses e pelo ano', async ({ page }) => {
  test.setTimeout(180_000);
  await staffLogin(page, 'equipe9@e2e.mikma', 'senha-e2e-123');
  const sales = page.getByRole('region', { name: 'Vendas' });
  const [year, month] = todayBr().split('-').map(Number);
  const monthName = MONTHS[month - 1];
  const previousMonth = MONTHS[(month + 10) % 12];
  const previousMonthYear = month === 1 ? year - 1 : year;

  await expect(sales.getByText(new RegExp(`^${monthName} até agora$`, 'i'))).toBeVisible();
  const { totalDoMes, pedidosDoMes } = await monthTotalsInDb();
  await expect.poll(async () => (await sales.textContent())?.replace(/\s/g, ' ')).toContain(reais(totalDoMes));
  await expect(sales).toContainText(`${pedidosDoMes} pedidos pagos.`);
  await expect(sales.getByRole('complementary', { name: new RegExp(`Destaques de ${monthName}`, 'i') })).toContainText(
    'A peça que mais saiu',
  );

  // Gráfico: as setas do teclado andam pelos dias.
  const chart = sales.getByRole('slider', { name: `Vendas de ${monthName}, dia a dia` });
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', new RegExp(`^\\S+, 1 de ${monthName}:`, 'i'));

  await sales.getByRole('button', { name: `Ver ${previousMonth} de ${previousMonthYear}` }).click();
  await expect(sales.getByText(`Em ${previousMonth} de ${previousMonthYear}`, { exact: true })).toBeVisible();
  await sales.getByRole('button', { name: /Voltar para este mês/ }).click();
  await expect(sales.getByText(new RegExp(`^${monthName} até agora$`, 'i'))).toBeVisible();

  await sales.getByRole('button', { name: 'Ano', exact: true }).click();
  await expect(sales.getByText(`${year} até agora`, { exact: true })).toBeVisible();
  await sales.getByRole('button', { name: new RegExp(`^${MONTHS[0]} de ${year}: .*Abrir o mês`, 'i') }).click();
  // Em janeiro, o primeiro mês do ano é o atual.
  const january = month === 1 ? /^janeiro até agora$/i : `Em ${MONTHS[0]} de ${year}`;
  await expect(sales.getByText(january, { exact: true })).toBeVisible();

  for (const theme of ['light', 'dark']) {
    await page.evaluate(t => sessionStorage.setItem('e2e-tema', t), theme);
    await page.reload();
    await expect(sales.getByText(new RegExp(`^${monthName} até agora$`, 'i'))).toBeVisible();
    // O axe mede o contraste na hora: espera os dados chegarem e as entradas terminarem.
    await expect(sales.locator('[aria-busy="true"]')).toHaveCount(0);
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'));
    await page.evaluate(AXE);
    const violations = await page.evaluate(async () => {
      // @ts-expect-error axe vem do script acima
      const r = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      });
      return r.violations.map(
        (v: { id: string; help: string; nodes: Array<{ target: string[] }> }) =>
          `${v.id}: ${v.help} (${v.nodes
            .slice(0, 2)
            .map(n => n.target.join(' '))
            .join(' | ')})`,
      );
    });
    expect(violations, `${theme}\n${violations.join('\n')}`).toEqual([]);
  }
});
