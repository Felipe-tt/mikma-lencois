/**
 * Autenticação do remetente de um e-mail recebido, lida dos cabeçalhos
 * Authentication-Results / Received-SPF que o servidor de entrada grava.
 *
 * O From é texto livre: qualquer um manda "De: cliente@gmail.com" e, sem
 * esta checagem, a mensagem entrava na conversa do cliente como se fosse
 * dele. Resultado:
 *  - 'pass': DMARC passou, ou DKIM passou com domínio alinhado ao From.
 *  - 'fail': algum resultado de DMARC/SPF/DKIM falhou sem um pass alinhado.
 *    Falha vence pass: quem forja o From também pode colar um
 *    Authentication-Results falso com "pass", mas não apaga o verdadeiro.
 *  - 'none': sem cabeçalho ou sem resultado conclusivo.
 */
export type SenderAuth = 'pass' | 'fail' | 'none';

const FAIL = new Set(['fail', 'softfail', 'permerror', 'quarantine', 'reject']);

function headerValues(headers: Record<string, unknown> | null | undefined, name: string): string[] {
  if (!headers) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== name) continue;
    if (Array.isArray(v)) out.push(...v.map(String));
    else if (v != null) out.push(String(v));
  }
  return out;
}

/** Domínio organizacional aproximado: os dois últimos rótulos (ou três em .com.br e afins). */
function orgDomain(d: string): string {
  const parts = d.toLowerCase().replace(/\.$/, '').split('.');
  const n = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

interface Result {
  method: string;
  value: string;
  props: Record<string, string>;
}

function parseResults(header: string): Result[] {
  const out: Result[] = [];
  // Comentários entre parênteses não contam (podem trazer "dkim=pass" de enfeite).
  const clean = header.replace(/\([^()]*\)/g, ' ');
  const re = /\b(dmarc|spf|dkim)\s*=\s*([a-z]+)([^;]*)/gi;
  for (const m of clean.matchAll(re)) {
    const props: Record<string, string> = {};
    for (const p of m[3].matchAll(/([a-z]+\.[a-z-]+)\s*=\s*"?([^\s";]+)"?/gi)) {
      props[p[1].toLowerCase()] = p[2].toLowerCase();
    }
    out.push({ method: m[1].toLowerCase(), value: m[2].toLowerCase(), props });
  }
  return out;
}

export function senderAuthFrom(headers: Record<string, unknown> | null | undefined, fromEmail: string): SenderAuth {
  const fromDomain = fromEmail.split('@')[1]?.toLowerCase() ?? '';
  const results = headerValues(headers, 'authentication-results').flatMap(parseResults);
  for (const v of headerValues(headers, 'received-spf')) {
    const m = /^\s*([a-z]+)/i.exec(v);
    if (m) results.push({ method: 'spf', value: m[1].toLowerCase(), props: {} });
  }
  if (results.length === 0 || !fromDomain) return 'none';

  if (results.some(r => r.method === 'dmarc' && FAIL.has(r.value))) return 'fail';
  if (results.some(r => r.method === 'dmarc' && r.value === 'pass')) return 'pass';

  const alignedDkim = results.some(
    r =>
      r.method === 'dkim' &&
      r.value === 'pass' &&
      !!r.props['header.d'] &&
      orgDomain(r.props['header.d']) === orgDomain(fromDomain),
  );
  if (alignedDkim) return 'pass';
  if (results.some(r => FAIL.has(r.value))) return 'fail';
  return 'none';
}
