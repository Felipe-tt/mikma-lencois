/**
 * Corpo da requisição com teto de tamanho. req.text() e req.json() leem
 * tudo o que chegar antes de qualquer conferência: numa rota pública, um
 * corpo de megabytes ocupa memória e CPU do servidor (1 vCPU) à toa. Aqui
 * o Content-Length grande é recusado sem ler nada, e sem ele (envio em
 * partes) a leitura para assim que passa do teto.
 */
export class BodyTooLargeError extends Error {
  constructor() {
    super('Payload muito grande');
    this.name = 'BodyTooLargeError';
  }
}

export async function readBodyText(req: Request, maxBytes: number): Promise<string> {
  return new TextDecoder().decode(await readBodyBytes(req, maxBytes));
}

/** Bytes crus, para quem confere assinatura sobre o corpo exato (webhooks). */
export async function readBodyBytes(req: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError();
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

/**
 * Troca direta de req.json(): mesmo comportamento (lança se o JSON é
 * inválido), mais o teto. Corpo grande demais também lança, então quem já
 * tratava o JSON inválido trata este caso do mesmo jeito.
 */
export async function readJson<T = unknown>(req: Request, maxBytes = 16_384): Promise<T> {
  return JSON.parse(await readBodyText(req, maxBytes)) as T;
}
