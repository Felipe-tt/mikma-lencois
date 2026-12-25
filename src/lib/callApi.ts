/**
 * Corpo de resposta das rotas da API: o erro vem em `error`, às vezes com
 * `code`. Os outros campos que a tela lê vêm em T, todos opcionais (a
 * resposta pode vir vazia).
 */
export type ApiData<T = object> = { error?: string; code?: string; [key: string]: unknown } & Partial<T>;

/**
 * Chamada à API do site com o login de quem está no navegador: token do
 * Firebase no Authorization, corpo em JSON e a resposta já lida (vazia
 * quando não é JSON). Sem login, lança erro como uma falha de rede.
 *
 * O SDK do login entra só na hora da chamada: importado direto aqui, ia
 * junto no JS inicial de toda página que usa a API (a do produto, por
 * causa das avaliações), uns 37 KB a mais antes da foto aparecer.
 */
export async function callApi<T = object>(
  path: string,
  { method = 'GET', body }: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<{ res: Response; data: ApiData<T> }> {
  const { auth } = await import('@/lib/firebase/client');
  const user = auth.currentUser;
  if (!user) throw new Error('Sua sessão expirou. Entre de novo.');
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method,
    headers:
      body === undefined
        ? { Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data: ApiData<T> = await res.json().catch(() => ({}));
  return { res, data };
}
