// O selo mostra no máximo "9+". O nome lido pelo leitor de tela precisa
// conter o mesmo texto que aparece (regra label-content-name-mismatch),
// então acima de 9 o rótulo leva o "9+" e o número de verdade.
export function cartBadgeText(count: number): string {
  return count > 9 ? '9+' : String(count);
}

export function cartLabel(count: number): string {
  if (count <= 0) return 'Carrinho';
  if (count === 1) return 'Carrinho, 1 item';
  if (count > 9) return `Carrinho, 9+ itens (${count} no total)`;
  return `Carrinho, ${count} itens`;
}
