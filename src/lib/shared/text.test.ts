import { describe, expect, it } from 'vitest';

import { foldText } from './text';

describe('foldText', () => {
  it('tira acentos, til e cedilha e põe em minúsculas', () => {
    expect(foldText('Lençóis de Algodão ÉGÍPCIO')).toBe('lencois de algodao egipcio');
  });
  it('não mexe em espaços', () => {
    expect(foldText(' Cama ')).toBe(' cama ');
  });
});
