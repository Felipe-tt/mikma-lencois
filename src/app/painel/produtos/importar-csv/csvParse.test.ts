import { describe, expect, it } from 'vitest';

import { decodeCsv } from './csvParse';

describe('texto da planilha', () => {
  it('lê o CSV do Excel (padrão do Windows) e o UTF-8, com os acentos certos', () => {
    const text = 'Nome;Preço\nLençol;89,90';
    const windows = Uint8Array.from(text, ch => ch.charCodeAt(0));
    expect(decodeCsv(windows.buffer)).toBe(text);
    expect(decodeCsv(new TextEncoder().encode(text).buffer as ArrayBuffer)).toBe(text);
  });
});
