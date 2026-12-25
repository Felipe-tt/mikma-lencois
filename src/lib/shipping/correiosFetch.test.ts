import { afterEach, describe, expect, it, vi } from 'vitest';

import { correiosFetch, resetBridgeToken } from './correiosFetch';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetBridgeToken();
});

describe('correiosFetch', () => {
  it('sem ponte configurada, chama os Correios direto', async () => {
    vi.stubEnv('CORREIOS_PONTE_URL', '');
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await correiosFetch('https://api.correios.com.br/preco/v1/nacional/03298?a=1', {
      headers: { Authorization: 'Bearer x' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.correios.com.br/preco/v1/nacional/03298?a=1');
  });

  it('com ponte, manda o mesmo caminho para ela com o token do Google e mantém o Authorization dos Correios', async () => {
    vi.stubEnv('CORREIOS_PONTE_URL', 'https://ponte.example.run.app/');
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.startsWith('http://metadata.google.internal') ? new Response('token-google') : new Response('{}'),
    );
    vi.stubGlobal('fetch', fetchMock);

    await correiosFetch('https://api.correios.com.br/token/v1/autentica/cartaopostagem', {
      method: 'POST',
      headers: { Authorization: 'Basic abc' },
      body: '{"numero":"1"}',
    });
    await correiosFetch('https://api.correios.com.br/srorastro/v1/objetos?codigosObjetos=AA123456789BR');

    const meta = fetchMock.mock.calls.filter(c => String(c[0]).startsWith('http://metadata'));
    expect(meta).toHaveLength(1); // token reaproveitado
    expect(meta[0][0]).toContain('audience=https%3A%2F%2Fponte.example.run.app');

    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe('https://ponte.example.run.app/token/v1/autentica/cartaopostagem');
    const h = new Headers(init.headers);
    expect(h.get('authorization')).toBe('Basic abc');
    expect(h.get('x-serverless-authorization')).toBe('Bearer token-google');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"numero":"1"}');
    expect(fetchMock.mock.calls[2][0]).toBe(
      'https://ponte.example.run.app/srorastro/v1/objetos?codigosObjetos=AA123456789BR',
    );
  });
});
