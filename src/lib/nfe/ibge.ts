/**
 * Código IBGE do município pelo CEP (a NF-e exige o código, não o nome).
 * ViaCEP é gratuito e não precisa de chave. Guarda em memória por instância.
 */
export type MunicipioCep =
  | { ibge: string }
  /** 'invalido': o CEP não existe ou não é da UF (corrigir o endereço). 'indisponivel': falha passageira da consulta. */
  | { falha: 'invalido' | 'indisponivel' };

const CACHE_MAX = 5_000;
const cache = new Map<string, { ibge: string; uf: string }>();

const mesmaUf = (a: string, b: string) => !a || !b || a.toUpperCase() === b.toUpperCase();

export async function municipioDoCep(cep: string, uf: string): Promise<MunicipioCep> {
  const digits = cep.replace(/\D/g, '');
  if (digits.length !== 8) return { falha: 'invalido' };
  const hit = cache.get(digits);
  // A UF confere também no cache: o mesmo CEP pode vir com outro estado.
  if (hit) return mesmaUf(hit.uf, uf) ? { ibge: hit.ibge } : { falha: 'invalido' };
  let data: { ibge?: string; uf?: string; erro?: boolean | string };
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    // 400: formato recusado (definitivo). Fora do ar, limite, 5xx: passageira.
    if (res.status === 400 || res.status === 404) return { falha: 'invalido' };
    if (!res.ok) return { falha: 'indisponivel' };
    data = await res.json();
  } catch {
    // Rede, tempo esgotado ou resposta que não é JSON (página de erro).
    return { falha: 'indisponivel' };
  }
  if (!data || typeof data !== 'object') return { falha: 'indisponivel' };
  if (data.erro || !data.ibge || !/^\d{7}$/.test(data.ibge)) return { falha: 'invalido' };
  // Código IBGE começa pelo código da UF: confere se o CEP é mesmo do estado informado.
  if (!mesmaUf(data.uf ?? '', uf)) return { falha: 'invalido' };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(digits, { ibge: data.ibge, uf: data.uf ?? '' });
  return { ibge: data.ibge };
}

/** Só o código (ou null em qualquer falha). */
export async function ibgeFromCep(cep: string, uf: string): Promise<string | null> {
  const r = await municipioDoCep(cep, uf);
  return 'ibge' in r ? r.ibge : null;
}
