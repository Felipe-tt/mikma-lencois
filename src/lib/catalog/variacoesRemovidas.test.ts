import { describe, expect, it } from 'vitest';

import { removedVariants } from './variacoesRemovidas';

describe('variacoesRemovidas', () => {
  const stock = {
    p1_casal_malha: { quantity: 3, reserved: 0 },
    p1_casal_cetim: { quantity: 0, reserved: 1 },
    p1_casal_linho: { quantity: 0, reserved: 0 },
  };

  it('nada sai quando todas as variações continuam', () => {
    expect(removedVariants('p1', stock, ['casal_malha', 'casal_cetim', 'casal_linho'])).toEqual({
      removidas: [],
      comEstoque: [],
      reservadas: [],
    });
  });

  it('separa a removida com estoque, a com pedido em aberto e a vazia', () => {
    const r = removedVariants('p1', stock, []);
    expect(r.removidas).toEqual(['p1_casal_malha', 'p1_casal_cetim', 'p1_casal_linho']);
    expect(r.comEstoque).toEqual(['p1_casal_malha', 'p1_casal_cetim']);
    expect(r.reservadas).toEqual(['p1_casal_cetim']);
  });

  it('troca de tamanho tira todas as do tamanho antigo', () => {
    expect(removedVariants('p1', stock, ['queen_malha']).removidas).toHaveLength(3);
  });
});
