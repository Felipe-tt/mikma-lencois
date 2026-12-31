/**
 * Endereço do catálogo com só o que foi tocado trocado. Volta para a primeira
 * página, porque a lista muda.
 */
export function catalogUrl(search: string, param: string, value: string | null | undefined): string {
  const params = new URLSearchParams(search);
  if (value) params.set(param, value);
  else params.delete(param);
  params.delete('pagina');
  // Vírgula legível no link compartilhado: "cor=areia,branco", não "%2C".
  const qs = params.toString().replace(/%2C/gi, ',');
  return qs ? `/produtos?${qs}` : '/produtos';
}

/** Lista de cores do endereço sem uma delas. */
export function withoutColor(search: string, key: string): string {
  const colors = new URLSearchParams(search).get('cor')?.split(',') ?? [];
  return colors.filter(c => c && c !== key).join(',');
}
