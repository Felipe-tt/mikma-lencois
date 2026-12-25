import type { ChangeEvent } from 'react';

const digitsIn = (s: string) => s.replace(/\D/g, '').length;

/** Posição logo depois do n-ésimo dígito de `s` (0 = início). */
function afterDigit(s: string, n: number): number {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < s.length; i++) {
    if (/\d/.test(s[i]) && ++seen === n) return i + 1;
  }
  return s.length;
}

/**
 * Máscara aplicada sem o cursor fugir. Antes, corrigir um dígito no meio do
 * CPF ou do celular jogava o cursor para o fim do campo, e o próximo dígito
 * entrava no lugar errado. Aqui o cursor fica depois do mesmo número de
 * dígitos que tinha antes da máscara. Apagar um separador (".", "-", ")")
 * com o backspace apaga o dígito ao lado dele: sem isso o separador voltava
 * na hora e o backspace parecia travado.
 *
 * `raw` e `caret` são o valor e o cursor que o navegador acabou de produzir;
 * `prev` é o valor mascarado de antes.
 */
export function remask(
  raw: string,
  caret: number,
  prev: string,
  mask: (v: string) => string,
  inputType?: string,
): { value: string; caret: number } {
  let source = raw;
  let before = digitsIn(raw.slice(0, caret));
  const onlySeparatorGone = digitsIn(raw) === digitsIn(prev) && raw.length < prev.length;
  if (onlySeparatorGone && inputType === 'deleteContentBackward' && before > 0) {
    const d = raw.replace(/\D/g, '');
    source = d.slice(0, before - 1) + d.slice(before);
    before -= 1;
  } else if (onlySeparatorGone && inputType === 'deleteContentForward') {
    const d = raw.replace(/\D/g, '');
    source = d.slice(0, before) + d.slice(before + 1);
  }
  const value = mask(source);
  // Cursor no fim (o caso comum, digitando em sequência) ou a máscara tirou
  // dígitos de um texto colado (+55, passou do tamanho): fica no fim. Um
  // dígito digitado no meio de um campo cheio entra ali e o último sai.
  if (caret >= raw.length || (digitsIn(value) < digitsIn(source) && inputType !== 'insertText')) {
    return { value, caret: value.length };
  }
  return { value, caret: afterDigit(value, before) };
}

/**
 * Para o onChange de um campo com máscara: devolve o valor mascarado e já
 * põe o valor e o cursor no campo, no mesmo evento (o React não mexe no
 * campo de novo, porque o valor já é o do estado).
 */
export function maskInput(e: ChangeEvent<HTMLInputElement>, prev: string, mask: (v: string) => string): string {
  const el = e.target;
  const caret = el.selectionStart ?? el.value.length;
  const { value, caret: at } = remask(el.value, caret, prev, mask, (e.nativeEvent as InputEvent).inputType);
  if (el.value !== value) el.value = value;
  if (document.activeElement === el) el.setSelectionRange(at, at);
  return value;
}

/* Mesma ideia para qualquer formato, não só dígitos (código de rastreio,
   CNPJ, valores do painel): `conta` diz quais caracteres contam. */
/**
 * Formata o campo no próprio evento sem o cursor fugir para o fim. Antes,
 * corrigir uma letra no meio do código de rastreio (ou um dígito no meio do
 * CNPJ) pulava o cursor para o fim, e a próxima tecla entrava no lugar
 * errado. Aqui o cursor fica depois do mesmo número de caracteres que contam
 * (`conta`: letras e números, só dígitos...) que tinha antes da formatação.
 *
 * Põe o valor e o cursor no campo e devolve o valor para o estado: o React
 * vê que o campo já está com o valor do estado e não mexe nele de novo.
 *
 * Com `prev` (valor de antes) e `inputType` do evento: o backspace num
 * separador (".", "-", "/") apaga o caractere antes dele. Sem isso a máscara
 * devolvia o separador na hora e o backspace parecia travado.
 */
export function formatKeepingCaret(
  el: HTMLInputElement,
  format: (raw: string) => string,
  conta: (ch: string) => boolean,
  opts: { prev?: string; inputType?: string } = {},
): string {
  let raw = el.value;
  let caret = el.selectionStart ?? raw.length;
  let next = format(raw);
  if (opts.inputType === 'deleteContentBackward' && opts.prev !== undefined && next === opts.prev && caret > 0) {
    let i = caret - 1;
    while (i >= 0 && !conta(raw[i])) i--;
    if (i >= 0) {
      raw = raw.slice(0, i) + raw.slice(i + 1);
      caret = i;
      next = format(raw);
    }
  }
  if (next === el.value) return next;
  if (caret >= raw.length) {
    el.value = next;
    return next;
  }
  let antes = 0;
  for (let i = 0; i < caret; i++) if (conta(raw[i])) antes++;
  let pos = 0;
  for (let seen = 0; pos < next.length && seen < antes; pos++) if (conta(next[pos])) seen++;
  el.value = next;
  try {
    el.setSelectionRange(pos, pos);
  } catch {
    /* campo sem seleção (type=number) */
  }
  return next;
}

export const isDigit = (ch: string) => ch >= '0' && ch <= '9';
export const isAlnum = (ch: string) => /[0-9A-Za-z]/.test(ch);
