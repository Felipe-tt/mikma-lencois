/** Minúsculas e sem acento ("Lençóis" vira "lencois"), para comparar e buscar. */
export function foldText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
