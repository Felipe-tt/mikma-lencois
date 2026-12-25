import { afterEach, describe, expect, it, vi } from 'vitest';

import { municipioDoCep } from './ibge';

const resposta = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const fetchCom = (...respostas: Array<Response | Error>) => {
  const fn = vi.fn(async () => {
    const r = respostas.shift();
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
    fetchCom(new Error('timeout'));
    expect(await municipioDoCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchCom(resposta(503, 'fora'));
    expect(await municipioDoCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchCom(resposta(429, 'limite'));
    expect(await municipioDoCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
    fetchCom(resposta(200, '<html>erro</html>'));
    expect(await municipioDoCep('01001-001', 'SP')).toEqual({ falha: 'indisponivel' });
  });

  it('CEP inexistente, mal formado ou de outra UF: definitivo', async () => {
    const fn = fetchCom(
      resposta(200, { erro: 'true' }),
      resposta(400, 'bad'),
      resposta(200, { ibge: '3304557', uf: 'RJ' }),
    );
    expect(await municipioDoCep('99999-999', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipioDoCep('01001-002', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipioDoCep('20010-000', 'SP')).toEqual({ falha: 'invalido' });
    expect(await municipioDoCep('123', 'SP')).toEqual({ falha: 'invalido' });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('guarda o acerto e confere a UF também no cache', async () => {
    const fn = fetchCom(resposta(200, { ibge: '3550308', uf: 'SP' }));
    expect(await municipioDoCep('01310-100', 'SP')).toEqual({ ibge: '3550308' });
    expect(await municipioDoCep('01310100', 'sp')).toEqual({ ibge: '3550308' });
    expect(await municipioDoCep('01310-100', 'RJ')).toEqual({ falha: 'invalido' });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
