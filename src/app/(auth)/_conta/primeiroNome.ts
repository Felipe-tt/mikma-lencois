const MAX = 14;

/** Primeiro nome, para cumprimentar. Composto comprido fica só com a primeira parte. */
export function primeiroNome(nome: string) {
  const primeiro = nome.normalize('NFC').trim().split(/\s+/)[0] ?? '';
  if (primeiro.length <= MAX) return primeiro;
  return Array.from(primeiro.split('-')[0]).slice(0, MAX).join('');
}
