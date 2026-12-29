const segmentos =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null;

/** Letras como a pessoa vê: "ã" digitado em dois códigos é uma letra só. */
export function letras(texto: string): string[] {
  return segmentos ? Array.from(segmentos.segment(texto), s => s.segment) : Array.from(texto);
}

const MAX = 14;

/** Primeiro nome, como vai bordado na etiqueta. Composto comprido fica só com a primeira parte. */
export function primeiroNome(nome: string) {
  const primeiro = nome.normalize('NFC').trim().split(/\s+/)[0] ?? '';
  if (letras(primeiro).length <= MAX) return primeiro;
  return letras(primeiro.split('-')[0] || primeiro)
    .slice(0, MAX)
    .join('');
}
