/**
 * fetch para a API dos Correios. Os Correios recusam conexões de fora do
 * Brasil e o site roda nos EUA: com CORREIOS_PONTE_URL configurada, a
 * chamada vai pela ponte em São Paulo (workers/correios-ponte), com o mesmo
 * caminho, método, cabeçalhos e corpo. A ponte só aceita quem tem o token do
 * Google da conta do site (servidor de metadados do Cloud Run), em
 * X-Serverless-Authorization; o Authorization continua sendo o dos Correios.
 * Sem a variável (testes, desenvolvimento), chama os Correios direto.
 */
import 'server-only';

let idToken: { value: string; expiresAt: number; audience: string } | null = null;

async function bridgeToken(audience: string): Promise<string> {
  if (idToken && idToken.audience === audience && idToken.expiresAt > Date.now()) return idToken.value;
  const res = await fetch(
    `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}`,
    { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000) },
  );
  if (!res.ok) throw new Error(`token da ponte dos Correios: HTTP ${res.status}`);
  // O token vale 1 h; renova com folga.
  idToken = { value: await res.text(), expiresAt: Date.now() + 45 * 60_000, audience };
  return idToken.value;
}

export async function correiosFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const bridgeUrl = process.env.CORREIOS_PONTE_URL?.replace(/\/+$/, '');
  if (!bridgeUrl) return fetch(url, init);
  const u = new URL(url);
  const headers = new Headers(init.headers);
  headers.set('X-Serverless-Authorization', `Bearer ${await bridgeToken(bridgeUrl)}`);
  return fetch(bridgeUrl + u.pathname + u.search, { ...init, headers });
}

/** Só para testes. */
export function resetBridgeToken() {
  idToken = null;
}
