import 'server-only';

/**
 * Catálogo vazio é falha de leitura (lib/catalog/catalog), não loja sem
 * produto. Com 200, o Google tirava os anúncios, os favoritos diziam que tudo
 * saiu da loja e a CDN guardava isso. Com 503, quem lê tenta de novo.
 */
export function emptyCatalogResponse(): Response {
  return new Response(JSON.stringify({ error: 'Catálogo fora do ar por um instante. Tente de novo.' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '60' },
  });
}
