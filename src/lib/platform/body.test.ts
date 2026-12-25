import { describe, expect, it } from 'vitest';

import { BodyTooLargeError, readBodyBytes, readBodyText, readJson } from './body';

function streamed(parts: string[]): Request {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
  return new Request('https://x.test/', { method: 'POST', body, duplex: 'half' } as RequestInit);
}

describe('readBodyText', () => {
  it('lê o corpo dentro do teto, com acento', async () => {
    const req = new Request('https://x.test/', { method: 'POST', body: '{"nome":"Lençóis"}' });
    expect(await readBodyText(req, 100)).toBe('{"nome":"Lençóis"}');
  });

  it('recusa pelo Content-Length sem ler', async () => {
    const req = new Request('https://x.test/', {
      method: 'POST',
      body: 'x'.repeat(50),
      headers: { 'content-length': '50' },
    });
    await expect(readBodyText(req, 10)).rejects.toBeInstanceOf(BodyTooLargeError);
  });

  it('sem Content-Length, para quando passa do teto (em bytes)', async () => {
    await expect(readBodyText(streamed(['abc', 'def', 'ghi']), 8)).rejects.toBeInstanceOf(BodyTooLargeError);
    await expect(readBodyText(streamed(['çç', 'çç', 'ç']), 9)).rejects.toBeInstanceOf(BodyTooLargeError);
    expect(await readBodyText(streamed(['abc', 'def']), 6)).toBe('abcdef');
  });

  it('corpo vazio vira texto vazio', async () => {
    expect(await readBodyText(new Request('https://x.test/', { method: 'POST' }), 10)).toBe('');
  });
});

describe('readJson', () => {
  it('parseia como req.json()', async () => {
    expect(await readJson(new Request('https://x.test/', { method: 'POST', body: '{"a":1}' }))).toEqual({ a: 1 });
  });

  it('lança com JSON inválido ou vazio, como req.json()', async () => {
    await expect(readJson(new Request('https://x.test/', { method: 'POST', body: '{' }))).rejects.toThrow();
    await expect(readJson(new Request('https://x.test/', { method: 'POST' }))).rejects.toThrow();
  });

  it('lança com corpo acima do teto', async () => {
    await expect(
      readJson(new Request('https://x.test/', { method: 'POST', body: JSON.stringify({ a: 'x'.repeat(100) }) }), 50),
    ).rejects.toBeInstanceOf(BodyTooLargeError);
  });
});

describe('readBodyBytes', () => {
  it('devolve os bytes exatos, para conferir assinatura', async () => {
    const bytes = await readBodyBytes(streamed(['{"a":', '"ç"}']), 1024);
    expect(Array.from(bytes)).toEqual(Array.from(new TextEncoder().encode('{"a":"ç"}')));
  });
  it('sem Content-Length, para quando passa do teto', async () => {
    await expect(readBodyBytes(streamed(['x'.repeat(40), 'x'.repeat(40)]), 64)).rejects.toBeInstanceOf(
      BodyTooLargeError,
    );
  });
});
