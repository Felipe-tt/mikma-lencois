import type { IdTokenResult, User } from 'firebase/auth';

/** Idade em que o login guardado ainda vale sem renovar. */
const FRESH_MS = 10 * 60 * 1000;

/**
 * Login da conta para abrir a página. Renovar custa uma ida ao servidor, e a
 * sacola, o checkout e os pedidos esperam por ela; o Firebase já confere ao
 * abrir se a conta ainda existe e está ativa. Comprador que renovou há pouco
 * (veio de outra página) usa o que tem. Equipe e painel renovam sempre: é
 * assim que um cargo que mudou aparece na hora. Quem autoriza é o servidor.
 */
export async function accountToken(
  user: Pick<User, 'getIdTokenResult'>,
  pathname: string,
  now = Date.now(),
): Promise<IdTokenResult> {
  const saved = await user.getIdTokenResult().catch(() => null);
  const age = saved ? now - Date.parse(saved.issuedAtTime) : NaN;
  const staff = saved?.claims.role === 'seller' || saved?.claims.role === 'admin';
  // Relógio do aparelho errado dá idade negativa ou enorme: renova.
  if (saved && !staff && !pathname.startsWith('/painel') && age >= 0 && age < FRESH_MS) return saved;
  // Sem internet a renovação falha: o login guardado ainda mostra a conta.
  return user.getIdTokenResult(true).catch(() => user.getIdTokenResult());
}
