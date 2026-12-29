import emailSpellChecker, { POPULAR_DOMAINS, POPULAR_TLDS } from '@zootools/email-spell-checker';

/**
 * Erro de digitação no domínio do e-mail (gmial.com, hotmial.com, gmail.con).
 * Módulo à parte de ./signup para o checkout não carregar o resto da
 * validação do cadastro (telefone, CPF).
 */

const BR_DOMAINS = [
  'uol.com',
  'uol.com.br',
  'bol.com.br',
  'terra.com.br',
  'ig.com.br',
  'oi.com.br',
  'globo.com',
  'r7.com',
  'live.com',
  'msn.com',
  'proton.me',
  'protonmail.com',
  'icloud.com',
  'me.com',
];
const BR_TLDS = ['com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'br'];

/**
 * Distância de edição entre dois textos, contando a troca de duas letras
 * vizinhas como um erro só (gmial → gmail).
 */
function distancia(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/**
 * Sugere correção de erro de digitação (gmial.com), ou null se estiver ok.
 * Só sugere o que parece um erro de dedo (até duas letras de diferença no
 * domínio): um domínio próprio, como casa.shop ou empresa.ind.br, não vira
 * "casa.se" ou "empresa.in". Em /entrar cada sugestão custa um toque a mais.
 */
export function suggestEmailFix(raw: string): string | null {
  const email = raw.normalize('NFKC').trim().toLowerCase();
  if (!email.includes('@')) return null;
  const hit = emailSpellChecker.run({
    email,
    domains: [...POPULAR_DOMAINS, ...BR_DOMAINS],
    topLevelDomains: [...POPULAR_TLDS, ...BR_TLDS],
  });
  if (!hit || hit.full === email) return null;
  const dominio = email.slice(email.lastIndexOf('@') + 1);
  // Sobra ou falta o fim (gmail.com.br, gmail): também é erro comum.
  const pontaErrada = dominio.startsWith(`${hit.domain}.`) || hit.domain.startsWith(`${dominio}.`);
  return pontaErrada || distancia(dominio, hit.domain) <= 2 ? hit.full : null;
}
