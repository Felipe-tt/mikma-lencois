import { describe, it, expect, vi } from 'vitest';

import { createSyncedCacheHandler, FIRST_SYNC_WINDOW_MS } from './cacheTagSync.mjs';

function setup(remote: Record<string, number> = {}, opts: { failRead?: boolean; slowRead?: boolean } = {}) {
  let t = 10 * FIRST_SYNC_WINDOW_MS;
  const inner = {
    get: vi.fn(async () => undefined),
    set: vi.fn(async () => {}),
    refreshTags: vi.fn(async () => {}),
    getExpiration: vi.fn(async () => 0),
    updateTags: vi.fn(async (_tags: string[], _d?: { expire?: number }) => {}),
  };
  const db = { ...remote };
  const store = {
    read: vi.fn(async () => {
      if (opts.failRead) throw new Error('offline');
      if (opts.slowRead) await new Promise(r => setTimeout(r, 50));
      return { ...db };
    }),
    write: vi.fn(async (tags: Record<string, number>) => {
      Object.assign(db, tags);
    }),
  };
  const log = vi.fn();
  const handler = createSyncedCacheHandler({
    inner,
    store: async () => store,
    now: () => t,
    intervalMs: 20_000,
    waitMs: 10,
    log,
  });
  return {
    handler,
    inner,
    store,
    db,
    log,
    advance: (ms: number) => {
      t += ms;
    },
    now: () => t,
  };
}

describe('cacheTagSync', () => {
  it('tag limpa aqui vai para o banco e não volta como eco', async () => {
    const { handler, inner, store, db, advance } = setup();
    await handler.updateTags(['products', 'produto-abc'], { expire: 0 });
    expect(inner.updateTags).toHaveBeenCalledWith(['products', 'produto-abc'], { expire: 0 });
    expect(Object.keys(db)).toEqual(['products', 'produto-abc']);

    await handler.refreshTags();
    expect(store.read).toHaveBeenCalledTimes(1);
    expect(inner.updateTags).toHaveBeenCalledTimes(1);
    advance(30_000);
    await handler.refreshTags();
    expect(inner.updateTags).toHaveBeenCalledTimes(1);
  });

  it('tag limpa pela outra instância é limpa aqui na próxima leitura', async () => {
    const a = setup();
    await a.handler.refreshTags(); // primeira leitura: banco vazio
    a.inner.updateTags.mockClear();

    a.advance(25_000);
    a.db['products'] = a.now();
    a.db['settings'] = a.now();
    await a.handler.refreshTags();
    expect(a.inner.updateTags).toHaveBeenCalledWith(['products', 'settings'], { expire: 0 });

    // A mesma marca não é aplicada de novo; uma nova, sim.
    a.inner.updateTags.mockClear();
    a.advance(25_000);
    await a.handler.refreshTags();
    expect(a.inner.updateTags).not.toHaveBeenCalled();
    a.advance(25_000);
    a.db['products'] = a.now();
    await a.handler.refreshTags();
    expect(a.inner.updateTags).toHaveBeenCalledWith(['products'], { expire: 0 });
  });

  it('lê o banco no máximo uma vez por intervalo', async () => {
    const { handler, store, advance } = setup();
    await handler.refreshTags();
    await handler.refreshTags();
    advance(19_000);
    await handler.refreshTags();
    expect(store.read).toHaveBeenCalledTimes(1);
    advance(2_000);
    await handler.refreshTags();
    expect(store.read).toHaveBeenCalledTimes(2);
  });

  it('ao subir, limpa só as tags recentes (as antigas já venceram)', async () => {
    const t0 = 10 * FIRST_SYNC_WINDOW_MS;
    const { handler, inner } = setup({ products: t0 - 60_000, 'produto-velho': t0 - FIRST_SYNC_WINDOW_MS - 1 });
    await handler.refreshTags();
    expect(inner.updateTags).toHaveBeenCalledWith(['products'], { expire: 0 });
  });

  it('banco fora do ar não derruba a página e avisa uma vez só', async () => {
    const { handler, log, advance } = setup({}, { failRead: true });
    await expect(handler.refreshTags()).resolves.toBeUndefined();
    advance(25_000);
    await expect(handler.refreshTags()).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('banco lento: a página segue e a leitura vale ao terminar', async () => {
    const { handler, inner, db } = setup({}, { slowRead: true });
    db['products'] = 10 * FIRST_SYNC_WINDOW_MS;
    await handler.refreshTags(); // espera só waitMs (10 ms)
    expect(inner.updateTags).not.toHaveBeenCalled();
    await new Promise(r => setTimeout(r, 80));
    expect(inner.updateTags).toHaveBeenCalledWith(['products'], { expire: 0 });
  });

  it('falha ao gravar não impede a limpeza local', async () => {
    const inner = {
      get: vi.fn(),
      set: vi.fn(),
      refreshTags: vi.fn(async () => {}),
      getExpiration: vi.fn(),
      updateTags: vi.fn(async () => {}),
    };
    const log = vi.fn();
    const handler = createSyncedCacheHandler({
      inner,
      log,
      store: async () => ({
        read: async () => ({}),
        write: async () => {
          throw new Error('quota');
        },
      }),
    });
    await expect(handler.updateTags(['settings'])).resolves.toBeUndefined();
    expect(inner.updateTags).toHaveBeenCalledWith(['settings'], undefined);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('sem banco (build, testes) funciona como o cache padrão', async () => {
    const inner = {
      get: vi.fn(async () => undefined),
      set: vi.fn(),
      refreshTags: vi.fn(async () => {}),
      getExpiration: vi.fn(async () => 7),
      updateTags: vi.fn(async () => {}),
    };
    const handler = createSyncedCacheHandler({ inner, store: async () => null });
    await handler.refreshTags();
    await handler.updateTags(['products'], { expire: 0 });
    expect(await handler.getExpiration(['x'])).toBe(7);
    expect(inner.refreshTags).toHaveBeenCalled();
    expect(inner.updateTags).toHaveBeenCalledTimes(1);
  });
});
