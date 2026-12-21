import { createHash } from 'node:crypto';

/**
 * ID da conversa do atendimento por e-mail: o próprio e-mail do cliente,
 * normalizado. Caractere fora de [a-z0-9.@_-] virava "_", e "ana+loja@x.com"
 * caía na mesma conversa de "ana_loja@x.com": a equipe respondia para o
 * endereço errado e a exportação de dados de um mostrava as mensagens do
 * outro. Quando a troca acontece, entra um sufixo com o hash do endereço
 * ("+" nunca sobra na parte normalizada, então os IDs não se repetem).
 */
export function conversationIdFor(email: string): string {
  const lower = email.toLowerCase();
  const base = lower.replace(/[^a-z0-9.@_-]/g, '_');
  if (base === lower) return base;
  return `${base}+${createHash('sha256').update(lower).digest('hex').slice(0, 12)}`;
}
