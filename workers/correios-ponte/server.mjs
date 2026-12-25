// Ponte dos Correios em São Paulo (Cloud Run, southamerica-east1).
//
// A API dos Correios (api.correios.com.br) passou a recusar conexões de fora
// do Brasil, e o site roda nos EUA (App Hosting, us-east4). O site manda as
// chamadas dos Correios para cá, e daqui elas saem com IP brasileiro.
//
// Quem pode chamar: só contas com run.invoker neste serviço (o site e o
// teste do GitHub), pelo token do Google em X-Serverless-Authorization. O
// Cloud Run confere antes de chegar aqui. O Authorization da requisição é o
// dos Correios e passa direto.
//
// Só repassa para api.correios.com.br, nos caminhos que o site usa. Sem
// dependências: roda na imagem oficial do Node (ver correios-ponte.yml).
import http from 'node:http';

const UPSTREAM = 'https://api.correios.com.br';
const ALLOWED_PATHS = ['/token/', '/preco/', '/prazo/', '/prepostagem/', '/srorastro/'];
const FORWARDED_HEADERS = ['authorization', 'content-type', 'accept', 'accept-language'];
const MAX_BODY_BYTES = 5 * 1024 * 1024;

http
  .createServer(async (req, res) => {
    // O endereço de destino é sempre UPSTREAM + caminho: o que vem na
    // requisição só escolhe o caminho (entre os permitidos) e a query.
    const requestUrl = new URL(req.url ?? '/', 'http://ponte');
    const requestPath = requestUrl.pathname;
    if (
      !/^[A-Za-z0-9/._-]+$/.test(requestPath) ||
      requestPath.includes('..') ||
      !ALLOWED_PATHS.some(c => requestPath.startsWith(c))
    ) {
      res.writeHead(404).end();
      return;
    }
    const url = `${UPSTREAM}${requestPath}${requestUrl.search}`;
    const chunks = [];
    let total = 0;
    for await (const p of req) {
      total += p.length;
      if (total > MAX_BODY_BYTES) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(p);
    }
    const headers = {};
    for (const h of FORWARDED_HEADERS) if (req.headers[h]) headers[h] = req.headers[h];
    try {
      const r = await fetch(url, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(chunks),
        signal: AbortSignal.timeout(25_000),
      });
      const responseBody = Buffer.from(await r.arrayBuffer());
      res
        .writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' })
        .end(responseBody);
    } catch (e) {
      console.warn('[ponte] Correios sem resposta:', requestPath, e?.cause?.code ?? e?.name);
      res.writeHead(504, { 'content-type': 'application/json' }).end('{"erro":"Correios sem resposta"}');
    }
  })
  .listen(Number(process.env.PORT) || 8080);
