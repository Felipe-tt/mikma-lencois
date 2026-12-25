import { describe, expect, it } from 'vitest';

import { baixaDasPerdidas, codigoLegivel, conteudoQr, lerCodigo, novoCodigo } from './pecas';

describe('pecas: códigos das etiquetas', () => {
  it('gera 8 caracteres sem letras que confundem', () => {
    for (let i = 0; i < 200; i++) expect(novoCodigo()).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  });

  it('usa os 32 símbolos do alfabeto', () => {
    const bytes = Uint8Array.from([0, 9, 10, 17, 18, 21, 27, 31]);
    expect(novoCodigo(() => bytes)).toBe('09AHJNVZ');
  });

  it('lê o QR, o código impresso e o digitado com erro comum', () => {
    expect(lerCodigo(conteudoQr('7H3K9QXA'))).toBe('7H3K9QXA');
    expect(lerCodigo('7h3k-9qxa')).toBe('7H3K9QXA');
    expect(lerCodigo(' 7H3K 9QXA ')).toBe('7H3K9QXA');
    expect(lerCodigo('O1IL0000')).toBe('01110000');
  });

  it('recusa QR de fora da loja', () => {
    expect(lerCodigo('https://exemplo.com')).toBeNull();
    expect(lerCodigo('MKP:123')).toBeNull();
    expect(lerCodigo('7H3K9QXAU')).toBeNull();
  });

  it('mostra o código em dois blocos', () => {
    expect(codigoLegivel('7H3K9QXA')).toBe('7H3K-9QXA');
  });
});

describe('pecas: baixa das perdidas no inventário', () => {
  it('peça sumida de verdade desce o número', () => {
    expect(baixaDasPerdidas({ perdidas: 1, quantidade: 8, etiquetadas: 2, pagas: 0 })).toBe(1);
  });

  it('etiqueta de pedido enviado sem bipar não desconta de novo', () => {
    // 5 no número, 7 etiquetas "no estoque": 2 saíram num pedido sem conferir.
    expect(baixaDasPerdidas({ perdidas: 2, quantidade: 5, etiquetadas: 7, pagas: 0 })).toBe(0);
    expect(baixaDasPerdidas({ perdidas: 3, quantidade: 5, etiquetadas: 7, pagas: 0 })).toBe(1);
  });

  it('peças de pedidos pagos na prateleira contam como da loja', () => {
    expect(baixaDasPerdidas({ perdidas: 1, quantidade: 4, etiquetadas: 6, pagas: 2 })).toBe(1);
  });

  it('nunca desce abaixo de zero', () => {
    expect(baixaDasPerdidas({ perdidas: 3, quantidade: 1, etiquetadas: 3, pagas: 2 })).toBe(1);
    expect(baixaDasPerdidas({ perdidas: 2, quantidade: 0, etiquetadas: 2, pagas: 2 })).toBe(0);
  });
});
