import { describe, expect, it } from 'vitest';
import { codigoLegivel, conteudoQr, lerCodigo, novoCodigo } from './pecas';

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
