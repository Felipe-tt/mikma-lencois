import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchViaCep } from './viaCep';

const reply = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));

describe('fetchViaCep', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('traduz os campos do ViaCEP', async () => {
    reply(200, { logradouro: 'Rua A', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR' });
    expect(await fetchViaCep('80000000')).toEqual({
      street: 'Rua A',
      neighborhood: 'Centro',
      city: 'Curitiba',
      state: 'PR',
    });
  });

  it('CEP inexistente devolve null', async () => {
    reply(200, { erro: 'true' });
    expect(await fetchViaCep('99999999')).toBeNull();
  });

  it('ViaCEP fora do ar lança erro', async () => {
    reply(502, {});
    await expect(fetchViaCep('80000000')).rejects.toThrow();
  });
});
