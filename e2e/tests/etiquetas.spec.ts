import { test, expect } from '@playwright/test';
import { prepare, staffLogin } from './helpers';
import { db, forgetPasskeys, stockOf } from './db';

test.beforeEach(async ({ context }) => { await prepare(context); });

async function codigos(sku: string, status: string): Promise<string[]> {
  const snap = await db().collection('pecas').where('sku', '==', sku).where('status', '==', status).get();
  return snap.docs.map(d => d.id);
}

test('painel: etiqueta peças novas, bipa a saída no balcão e desfaz', async ({ page }) => {
  await forgetPasskeys('equipe4@e2e.mikma');
  await staffLogin(page, 'equipe4@e2e.mikma', 'senha-e2e-123');
  await page.goto('/painel/estoque');
  await page.getByRole('link', { name: 'Etiquetas e leitor' }).click();
  await page.waitForURL(/\/painel\/estoque\/pecas$/);

  // Entrada: 2 peças novas somam no estoque e já saem desenhadas para imprimir.
  await page.getByRole('tab', { name: 'Etiquetar peças' }).click();
  await page.getByLabel('Qual peça?').fill('teste a');
  await page.getByRole('button', { name: /Lençol Solteiro Malha Teste A/ }).click();
  await page.getByLabel('Quantas etiquetas').fill('2');
  await page.getByRole('button', { name: 'Gerar 2 etiquetas' }).click();
  await expect(page.getByText('2 peças entraram no estoque')).toBeVisible();
  await expect(page.getByRole('img', { name: /^Etiqueta [0-9A-Z]{4}-[0-9A-Z]{4}$/ })).toHaveCount(2);
  expect(await stockOf('m1_v1')).toBe(7);
  const novas = await codigos('m1_v1', 'estoque');
  expect(novas).toHaveLength(2);

  // Estoque antigo: só etiqueta o que ainda não tem (7 na loja, 2 com etiqueta).
  await page.getByRole('button', { name: 'Etiquetar outras peças' }).click();
  await page.getByRole('button', { name: /Lençol Solteiro Malha Teste A/ }).click();
  await page.getByText('Já estavam na loja.').click();
  await page.getByLabel('Quantas etiquetas').fill('6');
  await page.getByRole('button', { name: 'Gerar 6 etiquetas' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Só 5 peças desta variação ainda sem etiqueta.' })).toBeVisible();

  // Saída: código digitado (sem câmera no teste), repetido não entra duas vezes.
  await page.getByRole('tab', { name: 'Bipar saída' }).click();
  const campo = page.getByLabel('Código da etiqueta');
  await campo.fill(`${novas[0].slice(0, 4)}-${novas[0].slice(4).toLowerCase()}`);
  await campo.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Lençol Solteiro Malha Teste A' })).toBeVisible();
  await page.getByRole('button', { name: 'Dar baixa em 1 peça' }).click();
  await expect(page.getByText('Baixa de 1 peça: Venda presencial (loja física).')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(6);
  expect(await codigos('m1_v1', 'saida')).toEqual([novas[0]]);

  // A mesma etiqueta de novo: avisa que já saiu e não entra na lista.
  await campo.fill(`MKP:${novas[0]}`);
  await campo.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'já saiu do estoque' })).toBeVisible();

  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(page.getByText('Desfeito: as peças voltaram ao estoque.')).toBeVisible();
  expect(await stockOf('m1_v1')).toBe(7);
  expect((await codigos('m1_v1', 'estoque')).sort()).toEqual([...novas].sort());
});
