import { describe, expect, it } from 'vitest';

import { remask } from './maskInput';
import { maskCep, maskCpf, maskPhone } from './masks';

describe('remask', () => {
  it('digitando no fim, o cursor fica no fim', () => {
    expect(remask('1234', 4, '123', maskCpf, 'insertText')).toEqual({ value: '123.4', caret: 5 });
  });

  it('corrigindo um dígito no meio do CPF, o cursor fica logo depois dele', () => {
    // "123.456.789-09": apaga o 5 (cursor depois dele, na posição 6).
    const prev = '123.456.789-09';
    const raw = '123.46.789-09';
    expect(remask(raw, 5, prev, maskCpf, 'deleteContentBackward')).toEqual({ value: '123.467.890-9', caret: 5 });
    // E digita o 8 no lugar: entra ali, não no fim.
    expect(remask('123.4867.890-9', 6, '123.467.890-9', maskCpf, 'insertText')).toEqual({
      value: '123.486.789-09',
      caret: 6,
    });
  });

  it('backspace logo depois do separador apaga o dígito anterior', () => {
    // Cursor depois do "-" do CEP: o navegador tira só o "-".
    expect(remask('12345678', 5, '12345-678', maskCep, 'deleteContentBackward')).toEqual({
      value: '12346-78',
      caret: 4,
    });
  });

  it('delete antes do separador apaga o dígito seguinte', () => {
    expect(remask('12345678', 5, '12345-678', maskCep, 'deleteContentForward')).toEqual({
      value: '12345-78',
      caret: 5,
    });
  });

  it('celular: corrigir o DDD não joga o cursor para o fim', () => {
    // "(47) 99999-0000": troca o 7 por 8 (apaga e digita).
    const r1 = remask('(4) 99999-0000', 2, '(47) 99999-0000', maskPhone, 'deleteContentBackward');
    expect(r1).toEqual({ value: '(49) 9999-0000', caret: 2 });
    const r2 = remask('(489) 9999-0000', 3, r1.value, maskPhone, 'insertText');
    expect(r2).toEqual({ value: '(48) 99999-0000', caret: 3 });
  });

  it('digitando no meio do campo cheio, o dígito entra ali e o cursor fica depois dele', () => {
    expect(remask('529.1982.247-25', 5, '529.982.247-25', maskCpf, 'insertText')).toEqual({
      value: '529.198.224-72',
      caret: 5,
    });
  });

  it('colado com mais dígitos do que cabe: cursor no fim', () => {
    expect(remask('123456789012345', 3, '', maskCpf, 'insertFromPaste')).toEqual({
      value: '123.456.789-01',
      caret: 14,
    });
  });
});
