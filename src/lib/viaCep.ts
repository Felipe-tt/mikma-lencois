/** Endereço de um CEP pelo ViaCEP (rua e bairro vêm vazios em CEP de cidade inteira). */
export interface ViaCepAddress {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
}

/**
 * Busca o endereço de um CEP de 8 dígitos no navegador. Devolve null quando
 * o CEP não existe e lança erro quando o ViaCEP não responde, para a tela
 * pedir o endereço à mão.
 */
export async function fetchViaCep(cep: string): Promise<ViaCepAddress | null> {
  const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(6_000) });
  if (!res.ok) throw new Error(`ViaCEP ${res.status}`);
  const d = (await res.json()) as {
    erro?: unknown;
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
  };
  if (d.erro) return null;
  return { street: d.logradouro ?? '', neighborhood: d.bairro ?? '', city: d.localidade ?? '', state: d.uf ?? '' };
}
