import { describe, it, expect, vi, beforeEach } from 'vitest';

import { loadCatalog, resetCatalogCache } from './catalog.client';

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response;

describe('loadCatalog', () => {
  beforeEach(() => resetCatalogCache());

  it('lê a API pública uma vez só e reaproveita', async () => {
    const f = vi.fn(async () => ok({ products: [{ id: 'p1' }] }));
    const a = await loadCatalog(f as unknown as typeof fetch);
    const b = await loadCatalog(f as unknown as typeof fetch);
    expect(a).toEqual([{ id: 'p1' }]);
    expect(b).toBe(a);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith('/api/products');
  });

  it('falha não fica em cache: a próxima chamada tenta de novo', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) } as Response)
      .mockResolvedValueOnce(ok({ products: [{ id: 'p2' }] }));
    await expect(loadCatalog(f as unknown as typeof fetch)).rejects.toThrow();
    expect(await loadCatalog(f as unknown as typeof fetch)).toEqual([{ id: 'p2' }]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('resposta sem lista vira catálogo vazio', async () => {
    expect(await loadCatalog((async () => ok({})) as unknown as typeof fetch)).toEqual([]);
  });
});
