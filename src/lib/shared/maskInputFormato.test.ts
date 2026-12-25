import { describe, expect, it } from 'vitest';

import { maskCnpj } from '@/lib/shared/masks';

import { formatKeepingCaret, isDigit } from './maskInput';

/** Campo de mentira: valor e cursor, como o navegador deixa depois da tecla. */
function campo(value: string, caret: number) {
  const el = {
    value,
    selectionStart: caret,
    selectionEnd: caret,
    setSelectionRange(a: number) {
      this.selectionStart = a;
      this.selectionEnd = a;
    },
  };
  return el as unknown as HTMLInputElement & { selectionStart: number };
}

const rastreio = (v: string) => v.toUpperCase().replace(/\s+/g, '');
const naoEspaco = (ch: string) => !/\s/.test(ch);

describe('formatKeepingCaret', () => {
  it('letra minúscula corrigida no meio do rastreio: cursor fica logo depois dela', () => {
    // "AA123456789BR" com o "1" trocado por "x" (cursor depois do x).
    const el = campo('AAx23456789BR', 3);
    expect(formatKeepingCaret(el, rastreio, naoEspaco)).toBe('AAX23456789BR');
    expect(el.selectionStart).toBe(3);
  });

  it('espaço colado no meio some e o cursor não pula para o fim', () => {
    const el = campo('AA12 3456789BR', 5);
    expect(formatKeepingCaret(el, rastreio, naoEspaco)).toBe('AA123456789BR');
    expect(el.selectionStart).toBe(4);
  });

  it('dígito no meio do CNPJ: a máscara anda e o cursor acompanha o dígito', () => {
    // "12.345.678/0001-9" e um 9 digitado depois do "12".
    const el = campo('129.345.678/0001-9', 3);
    const v = formatKeepingCaret(el, maskCnpj, isDigit);
    expect(v).toBe('12.934.567/8000-19');
    expect(v.slice(0, el.selectionStart).replace(/\D/g, '')).toBe('129');
  });

  it('backspace logo depois do ponto apaga o dígito antes dele', () => {
    const prev = '12.345.678/0001-90';
    // O navegador tirou só o "." (cursor onde ele estava).
    const el = campo('12345.678/0001-90', 2);
    const v = formatKeepingCaret(el, maskCnpj, isDigit, { prev, inputType: 'deleteContentBackward' });
    expect(v.replace(/\D/g, '')).toBe('1345678000190');
    expect(v.slice(0, el.selectionStart).replace(/\D/g, '')).toBe('1');
  });

  it('digitando no fim: valor formatado e cursor no fim', () => {
    const el = campo('aa1', 3);
    expect(formatKeepingCaret(el, rastreio, naoEspaco)).toBe('AA1');
    expect(el.value).toBe('AA1');
  });
});
