import { describe, expect, it, vi } from 'vitest';

import { failureNotice, sendInBatches } from './pieceBatches';

const codes = Array.from({ length: 5 }, (_, i) => `ABCD000${i}`);

describe('sendInBatches', () => {
  it('tudo certo: soma a baixa e não lista falhas', async () => {
    const send = vi.fn(async (c: string[]) => ({ ok: true, baixa: c.length }));
    const r = await sendInBatches(codes, send, 2);
    expect(send).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ feitos: codes, falharam: [], erros: [], baixa: 5 });
  });

  it('um lote falha: segue com os outros e diz quais ficaram de fora', async () => {
    const send = vi.fn(async (c: string[]) =>
      c.includes('ABCD0002')
        ? { ok: false, erro: 'A peça ABCD0002 não está mais no estoque.' }
        : { ok: true, baixa: c.length },
    );
    const r = await sendInBatches(codes, send, 2);
    expect(send).toHaveBeenCalledTimes(3);
    expect(r.feitos).toEqual(['ABCD0000', 'ABCD0001', 'ABCD0004']);
    expect(r.falharam).toEqual(['ABCD0002', 'ABCD0003']);
    expect(r.baixa).toBe(3);
    expect(failureNotice(r)).toBe(
      '2 peças não foram: ABCD-0002, ABCD-0003. A peça ABCD0002 não está mais no estoque. Elas continuam na lista para tentar de novo.',
    );
  });

  it('sem conexão num lote: conta como falha, sem estourar', async () => {
    let n = 0;
    const r = await sendInBatches(
      codes,
      async c => {
        if (n++ === 0) throw new Error('rede');
        return { ok: true, baixa: c.length };
      },
      2,
    );
    expect(r.falharam).toEqual(['ABCD0000', 'ABCD0001']);
    expect(r.erros).toEqual(['Sem conexão.']);
    expect(failureNotice(r, 1)).toContain('ABCD-0000 e mais 1.');
  });
});
