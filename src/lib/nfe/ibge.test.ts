import { afterEach, describe, expect, it, vi } from 'vitest';

import { municipalityFromCep } from './ibge';

const response = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const fetchWith = (...responses: Array<Response | Error>) => {
  const fn = vi.fn(async () => {
    const r = responses.shift();
    if (!r || r instanceof Error) throw r ?? new Error('sem resposta');
    return r;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('município pelo CEP (ViaCEP)', () => {
  it('rede, tempo esgotado, 5xx, limite ou página de erro: falha passageira', async () => {
    fetchWith(new Error('timeout'));
    expect(await municipalityFromCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchWith(response(503, 'fora'));
    expect(await municipalityFromCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchWith(response(429, 'limite'));
    expect(await municipalityFromCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchWith(response(200, '<html>erro</html>'));
    expect(await municipalityFromCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
  });

  it('CEP inexistente, mal formado ou de outra UF: definitivo', async () => {
    const fn = fetchWith(
      response(200, { erro: 'true' }),
      response(400, 'bad'),
      response(200, { ibge: '3304557', uf: 'RJ' }),
    );
    expect(await municipalityFromCep('99999-999', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipalityFromCep('01001-002', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipalityFromCep('20010-000', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipalityFromCep('123', 'SP')).toEqual({ falha: 'invalido' });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('guarda o acerto e confere a UF também no cache', async () => {
    const fn = fetchWith(response(200, { ibge: '3550308', uf: 'SP' }));
    expect(await municipalityFromCep('01310-100', 'SP')).toEqual({ ibge: '3550308' });
    expect(await municipalityFromCep('01310100', 'sp')).toEqual({ ibge: '3550308' });
    expect(await municipalityFromCep('01310-100', 'RJ')).toEqual({ falha: 'invalido' });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
