import { readFileSync } from 'node:fs';

import { test, expect } from '@playwright/test';

import { forgetPasskeys } from './db';
import { prepare, staffLogin } from './helpers';
import { apagarVendas, semearVendas, totaisDoMesNoBanco } from './vendas';

/**
 * Vendas no Início do painel com muitos pedidos pagos em vários meses: o
 * total do mês bate com o banco, as setas andam pelos meses, o ano abre e
 * cada mês do ano abre o mês, o gráfico responde às setas do teclado e a
 * tela cheia passa no axe nos dois temas.
 */
const AXE = readFileSync(`${process.cwd()}/node_modules/axe-core/axe.min.js`, 'utf8');
const MESES = [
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
const hojeBr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const reais = (c: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100).replace(/\s/g, ' ');

test.beforeAll(async () => {
  await apagarVendas();
  await semearVendas('muitas');
});
test.afterAll(async () => {
  await apagarVendas();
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
  await forgetPasskeys('equipe9@e2e.mikma');
  await staffLogin(page, 'equipe9@e2e.mikma', 'senha-e2e-123');
  const vendas = page.getByRole('region', { name: 'Vendas' });
  const [ano, mes] = hojeBr().split('-').map(Number);
  const nomeMes = MESES[mes - 1];
  const mesAnterior = MESES[(mes + 10) % 12];
  const anoDoAnterior = mes === 1 ? ano - 1 : ano;

  await expect(vendas.getByText(new RegExp(`^${nomeMes} até agora$`, 'i'))).toBeVisible();
  const { totalDoMes, pedidosDoMes } = await totaisDoMesNoBanco();
  await expect.poll(async () => (await vendas.textContent())?.replace(/\s/g, ' ')).toContain(reais(totalDoMes));
  await expect(vendas).toContainText(`${pedidosDoMes} pedidos pagos.`);
  await expect(vendas.getByRole('complementary', { name: new RegExp(`Destaques de ${nomeMes}`, 'i') })).toContainText(
    'A peça que mais saiu',
  );

  // Gráfico: as setas do teclado andam pelos dias.
  const grafico = vendas.getByRole('slider', { name: `Vendas de ${nomeMes}, dia a dia` });
  await grafico.focus();
  await page.keyboard.press('Home');
  await expect(grafico).toHaveAttribute('aria-valuetext', new RegExp(`^\\S+, 1 de ${nomeMes}:`, 'i'));

  await vendas.getByRole('button', { name: `Ver ${mesAnterior} de ${anoDoAnterior}` }).click();
  await expect(vendas.getByText(`Em ${mesAnterior} de ${anoDoAnterior}`, { exact: true })).toBeVisible();
  await vendas.getByRole('button', { name: /Voltar para este mês/ }).click();
  await expect(vendas.getByText(new RegExp(`^${nomeMes} até agora$`, 'i'))).toBeVisible();

  await vendas.getByRole('button', { name: 'Ano', exact: true }).click();
  await expect(vendas.getByText(`${ano} até agora`, { exact: true })).toBeVisible();
  await vendas.getByRole('button', { name: new RegExp(`^${MESES[0]} de ${ano}: .*Abrir o mês`, 'i') }).click();
  await expect(vendas.getByText(`Em ${MESES[0]} de ${ano}`, { exact: true })).toBeVisible();

  for (const tema of ['light', 'dark']) {
    await page.evaluate(t => sessionStorage.setItem('e2e-tema', t), tema);
    await page.reload();
    await expect(vendas.getByText(new RegExp(`^${nomeMes} até agora$`, 'i'))).toBeVisible();
    // O axe mede o contraste na hora: espera os dados chegarem e as entradas terminarem.
    await expect(vendas.locator('[aria-busy="true"]')).toHaveCount(0);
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
    expect(violations, `${tema}\n${violations.join('\n')}`).toEqual([]);
  }
});
