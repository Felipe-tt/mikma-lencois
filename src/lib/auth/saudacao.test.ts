import { describe, expect, it } from 'vitest';

import { periodoDoDia, SAUDACAO, SCRIPT_PERIODO } from './saudacao';

describe('periodoDoDia', () => {
  it('manhã das 5h às 11h59, tarde das 12h às 17h59, noite no resto', () => {
    expect([4, 5, 11, 12, 17, 18, 23, 0].map(periodoDoDia)).toEqual([
      'noite',
      'manha',
      'manha',
      'tarde',
      'tarde',
      'noite',
      'noite',
      'noite',
    ]);
  });

  it('dá a frase de cada período', () => {
    expect(SAUDACAO[periodoDoDia(8)]).toBe('Bom dia.');
    expect(SAUDACAO[periodoDoDia(15)]).toBe('Boa tarde.');
    expect(SAUDACAO[periodoDoDia(21)]).toBe('Boa noite.');
  });

  it('o script do <head> decide igual a periodoDoDia em toda hora do dia', () => {
    for (let h = 0; h < 24; h++) {
      const html = { dataset: {} as Record<string, string> };
      const fakeDate = class {
        getHours() {
          return h;
        }
      };
      new Function('Date', 'document', SCRIPT_PERIODO)(fakeDate, { documentElement: html });
      expect(html.dataset.periodo, `${h}h`).toBe(periodoDoDia(h));
    }
  });
});
