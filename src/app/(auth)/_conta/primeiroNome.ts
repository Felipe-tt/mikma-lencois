const segmentos =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null;

/** Letras como a pessoa vê: "ã" digitado em dois códigos é uma letra só. */
export function letras(texto: string): string[] {
  return segmentos ? Array.from(segmentos.segment(texto), s => s.segment) : Array.from(texto);
}

/** Primeiro nome, como vai bordado na etiqueta (até 14 letras). */
export function primeiroNome(nome: string) {
  const primeiro = nome.normalize('NFC').trim().split(/\s+/)[0] ?? '';
  return letras(primeiro).slice(0, 14).join('');
}
