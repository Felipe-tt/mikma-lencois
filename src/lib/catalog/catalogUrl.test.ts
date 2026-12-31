import { expect, it } from 'vitest';

import { catalogUrl, withoutColor } from './catalogUrl';

it('troca só o parâmetro tocado e volta para a primeira página', () => {
  expect(catalogUrl('?tamanho=casal&pagina=3', 'cor', 'areia,branco')).toBe('/produtos?tamanho=casal&cor=areia,branco');
  expect(catalogUrl('?tamanho=casal&cor=areia', 'tamanho', null)).toBe('/produtos?cor=areia');
  expect(catalogUrl('?tamanho=casal', 'tamanho', undefined)).toBe('/produtos');
});

it('tira uma cor e deixa as outras', () => {
  expect(withoutColor('?cor=areia,branco', 'areia')).toBe('branco');
  expect(withoutColor('?cor=areia', 'areia')).toBe('');
  expect(withoutColor('', 'areia')).toBe('');
});
