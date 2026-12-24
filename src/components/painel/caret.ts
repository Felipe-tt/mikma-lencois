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
export function formatKeepingCaret(el: HTMLInputElement, format: (raw: string) => string, conta: (ch: string) => boolean,
  opts: { prev?: string; inputType?: string } = {}): string {
  let raw = el.value;
  let caret = el.selectionStart ?? raw.length;
  let next = format(raw);
  if (opts.inputType === 'deleteContentBackward' && opts.prev !== undefined && next === opts.prev && caret > 0) {
    let i = caret - 1;
    while (i >= 0 && !conta(raw[i])) i--;
    if (i >= 0) { raw = raw.slice(0, i) + raw.slice(i + 1); caret = i; next = format(raw); }
  }
  if (next === el.value) return next;
  if (caret >= raw.length) { el.value = next; return next; }
  let antes = 0;
  for (let i = 0; i < caret; i++) if (conta(raw[i])) antes++;
  let pos = 0;
  for (let seen = 0; pos < next.length && seen < antes; pos++) if (conta(next[pos])) seen++;
  el.value = next;
  try { el.setSelectionRange(pos, pos); } catch { /* campo sem seleção (type=number) */ }
  return next;
}

export const isDigit = (ch: string) => ch >= '0' && ch <= '9';
export const isAlnum = (ch: string) => /[0-9A-Za-z]/.test(ch);
