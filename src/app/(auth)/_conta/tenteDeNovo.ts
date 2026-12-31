/**
 * Falha que não é do link: sem internet, servidor fora ou muitas tentativas.
 * Sem separar, quem abria o e-mail com sinal ruim lia que o link não valia.
 */
export class TenteDeNovo extends Error {}

/** POST/GET de um link do e-mail. Recusa do link sobe com o texto do servidor. */
export async function chamaLink(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new TenteDeNovo('Não deu para falar com a loja. Confira a internet e tente de novo.');
  }
  const d = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return d;
  if (res.status === 429 && typeof d.error === 'string') throw new TenteDeNovo(d.error);
  if (res.status === 429 || res.status >= 500) {
    throw new TenteDeNovo('Não deu para conferir agora. Espere um pouco e tente de novo.');
  }
  throw new Error(typeof d.error === 'string' ? d.error : '');
}
