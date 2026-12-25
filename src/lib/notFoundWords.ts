/**
 * Palavras do endereço quebrado para a busca da 404 (components/NotFoundSearch):
 * /produtos/lencol-casal-branco vira "lencol casal branco". Só palavras em
 * minúsculas, com 3 letras ou mais: código de produto (letras e números
 * misturados) e pedaços como "v2" ficam de fora.
 */
export function wordsFromPath(pathname: string): string {
  const last = pathname.split('/').filter(Boolean).pop() ?? '';
  let text = last;
  try {
    text = decodeURIComponent(last);
  } catch {}
  return text
    .split(/[-_+\s.]+/)
    .filter(w => w.length >= 3 && /^\p{Ll}+$/u.test(w))
    .slice(0, 5)
    .join(' ');
}
