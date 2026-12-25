import { describe, expect, it } from 'vitest';

import { wordsFromPath } from './notFoundWords';

describe('wordsFromPath', () => {
  it('tira as palavras do último pedaço do endereço', () => {
    expect(wordsFromPath('/produtos/lencol-casal-branco')).toBe('lencol casal branco');
    expect(wordsFromPath('/colecao/jogo_de_cama_king/')).toBe('jogo cama king');
  });
  it('aceita acento, codificado ou não', () => {
    expect(wordsFromPath('/produtos/len%C3%A7ol-solteiro')).toBe('lençol solteiro');
    expect(wordsFromPath('/fronha-avulsa-algodão')).toBe('fronha avulsa algodão');
  });
  it('código de produto e lixo não viram busca', () => {
    expect(wordsFromPath('/produtos/aB3dE9xYz12Qw')).toBe('');
    expect(wordsFromPath('/produtos/p1')).toBe('');
    expect(wordsFromPath('/%E0%A4%A')).toBe('');
    expect(wordsFromPath('/')).toBe('');
  });
});
