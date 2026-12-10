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

const DESTINO = 'https://api.correios.com.br';
const CAMINHOS = ['/token/', '/preco/', '/prazo/', '/prepostagem/', '/srorastro/'];
const CABECALHOS = ['authorization', 'content-type', 'accept', 'accept-language'];
const LIMITE = 5 * 1024 * 1024;

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', DESTINO);
  if (url.origin !== DESTINO || !CAMINHOS.some(c => url.pathname.startsWith(c))) {
    res.writeHead(404).end();
    return;
  }
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > LIMITE) { res.writeHead(413).end(); return; }
    partes.push(p);
  }
  const headers = {};
  for (const h of CABECALHOS) if (req.headers[h]) headers[h] = req.headers[h];
  try {
    const r = await fetch(url, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method ?? 'GET') ? undefined : Buffer.concat(partes),
      signal: AbortSignal.timeout(25_000),
    });
    const corpo = Buffer.from(await r.arrayBuffer());
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/octet-stream' }).end(corpo);
  } catch (e) {
    console.warn('[ponte] Correios sem resposta:', url.pathname, e?.cause?.code ?? e?.name);
    res.writeHead(504, { 'content-type': 'application/json' }).end('{"erro":"Correios sem resposta"}');
  }
}).listen(Number(process.env.PORT) || 8080);
