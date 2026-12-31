import { afterEach, expect, it, vi } from 'vitest';

import { chamaLink, TenteDeNovo } from './tenteDeNovo';

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

it('sem internet, servidor fora e limite: dá para tentar de novo com o mesmo link', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  await expect(chamaLink('/x')).rejects.toBeInstanceOf(TenteDeNovo);
  answer(503, {});
  await expect(chamaLink('/x')).rejects.toBeInstanceOf(TenteDeNovo);
  answer(429, { error: 'Espere 1 minuto.' });
  await expect(chamaLink('/x')).rejects.toThrow('Espere 1 minuto.');
});

it('recusa do link sobe com o texto do servidor', async () => {
  answer(400, { error: 'Link expirado.' });
  const err = await chamaLink('/x').catch((e: unknown) => e);
  expect(err).not.toBeInstanceOf(TenteDeNovo);
  expect((err as Error).message).toBe('Link expirado.');
});
