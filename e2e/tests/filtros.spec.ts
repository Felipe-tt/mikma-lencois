import { test, expect, type Page } from '@playwright/test';

import { prepare } from './helpers';

test.beforeEach(async ({ context }) => {
  await prepare(context);
});

const BRANCO = 'Lençol Casal Malha Branco';
const AREIA = 'Lençol Queen Malha Areia';
const CINZA = 'Jogo de Cama King Malha Cinza';
const AZUL = 'Fronha Avulsa Malha Azul';

async function expectShown(page: Page, shown: string[]) {
  for (const name of [BRANCO, AREIA, CINZA, AZUL]) {
    if (shown.includes(name)) {
      await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible();
    } else {
      await expect(page.getByText(name)).toHaveCount(0);
    }
  }
}

test('filtros de preço e cor: aplicar, juntar com tamanho, tirar e limpar', async ({ page }) => {
  await page.goto('/produtos');
  const preco = page.getByRole('navigation', { name: 'Preço no PIX' });
  const cor = page.getByRole('navigation', { name: 'Cor' });

  // Preço no PIX (o verde do cartão): 189,90 e 259,90 ficam na faixa do meio.
  await preco.getByRole('link', { name: 'R$ 100 a 300' }).click();
  await expect(page).toHaveURL(/preco=100-300/);
  await expectShown(page, [BRANCO, AREIA]);
  await expect(page.getByText('2 produtos')).toBeVisible();
  await expect(preco.getByRole('link', { name: 'R$ 100 a 300' })).toHaveAttribute('aria-current', 'page');

  // Cor junta com o preço e fica na URL.
  await cor.getByRole('link', { name: 'Areia' }).click();
  await expect(page).toHaveURL(/cor=areia/);
  await expect(page).toHaveURL(/preco=100-300/);
  await expectShown(page, [AREIA]);
  await expect(cor.getByRole('link', { name: 'Areia' })).toHaveAttribute('aria-current', 'true');

  // Segunda cor soma com a primeira; cada uma ganha o seu X.
  await cor.getByRole('link', { name: 'Branco' }).click();
  await expect(page).toHaveURL(/cor=branco,areia/);
  await expect(page).toHaveURL(/preco=100-300/);
  await expectShown(page, [BRANCO, AREIA]);
  await expect(cor.getByRole('link', { name: 'Branco' })).toHaveAttribute('aria-current', 'true');
  await expect(cor.getByRole('link', { name: 'Areia' })).toHaveAttribute('aria-current', 'true');
  await expect(cor.getByText('2 cores')).toBeVisible();

  // O X do Branco tira só ele; tocar na bolinha marcada também.
  await page.getByRole('link', { name: 'Tirar filtro Branco' }).click();
  await expect(page).toHaveURL(/cor=areia(&|$)/);
  await expectShown(page, [AREIA]);
  await cor.getByRole('link', { name: 'Branco' }).click();
  await expect(page).toHaveURL(/cor=branco,areia/);
  await cor.getByRole('link', { name: 'Branco' }).click();
  await expect(page).toHaveURL(/cor=areia(&|$)/);
  await expectShown(page, [AREIA]);

  // Tamanho sem aquela cor: lista vazia com o próximo passo.
  await page
    .getByRole('navigation', { name: 'Tamanho' })
    .getByRole('link', { name: /^Casal/ })
    .click();
  await expect(page).toHaveURL(/tamanho=casal/);
  await expect(page.getByText('Nenhum produto com esses filtros')).toBeVisible();

  // Tirar só a cor pelo X do filtro.
  await page.getByRole('link', { name: 'Tirar filtro Areia' }).click();
  await expect(page).not.toHaveURL(/cor=/);
  await expectShown(page, [BRANCO]);

  // Voltar do navegador traz a cor de volta.
  await page.goBack();
  await expect(page).toHaveURL(/cor=areia/);
  await expect(page.getByText('Nenhum produto com esses filtros')).toBeVisible();

  // Limpar tira todos.
  await page.getByRole('link', { name: 'Limpar filtros' }).first().click();
  await expect(page).not.toHaveURL(/preco=|cor=|tamanho=/);
  await expectShown(page, [BRANCO, AREIA, CINZA, AZUL]);
});

test('link com filtros abre igual e junta com a busca', async ({ page }) => {
  await page.goto('/produtos?q=lencol&cor=branco');
  await expectShown(page, [BRANCO]);
  await expect(page.getByRole('link', { name: 'Tirar filtro Branco' })).toBeVisible();

  // Duas cores no link (em qualquer ordem) abrem as duas marcadas.
  await page.goto('/produtos?cor=areia,branco&ordem=preco_asc');
  await expectShown(page, [BRANCO, AREIA]);
  await expect(page.getByRole('link', { name: 'Tirar filtro Areia' })).toBeVisible();
  await page.getByRole('link', { name: 'Tirar filtro Areia' }).click();
  await expect(page).toHaveURL(/cor=branco(&|$)/);
  await expect(page).toHaveURL(/ordem=preco_asc/);
  await expectShown(page, [BRANCO]);

  await page.goto('/produtos?preco=acima-300');
  await expectShown(page, [CINZA]);
  await expect(page.getByRole('link', { name: 'Tirar filtro Acima de R$ 300 no PIX' })).toBeVisible();
});
