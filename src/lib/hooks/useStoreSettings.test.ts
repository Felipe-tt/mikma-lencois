import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Snap {
  exists: () => boolean;
  data: () => Record<string, unknown> | undefined;
  metadata: { fromCache: boolean };
}

const fs = vi.hoisted(() => ({
  onSnapshot: vi.fn(),
  emit: undefined as undefined | ((snap: Snap) => void),
  fail: undefined as undefined | ((e: unknown) => void),
}));

vi.mock('@/lib/firebase/lazyDb', () => ({
  loadFirestore: async () => ({
    db: {},
    doc: (_db: unknown, ...path: string[]) => path.join('/'),
    onSnapshot: fs.onSnapshot,
  }),
}));

const snap = (data: Record<string, unknown> | undefined, fromCache = false): Snap => ({
  exists: () => data !== undefined,
  data: () => data,
  metadata: { fromCache },
});

const flush = () => new Promise(r => setTimeout(r, 0));

describe('loadStoreSettings', () => {
  beforeEach(() => {
    vi.resetModules();
    fs.onSnapshot.mockReset();
    fs.onSnapshot.mockImplementation(
      (_ref: unknown, _options: unknown, onNext: (s: Snap) => void, onError: (e: unknown) => void) => {
        fs.emit = onNext;
        fs.fail = onError;
        return () => {};
      },
    );
  });

  it('lê settings/store uma vez só para todas as telas', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    const a = loadStoreSettings();
    const b = loadStoreSettings();
    await flush();
    expect(fs.onSnapshot).toHaveBeenCalledTimes(1);
    expect(fs.onSnapshot.mock.calls[0][0]).toBe('settings/store');
    expect(fs.onSnapshot.mock.calls[0][1]).toEqual({ includeMetadataChanges: true });
    fs.emit!(snap({ storeName: 'Loja X' }));
    const [sa, sb] = await Promise.all([a, b]);
    expect(sa).toEqual({ storeName: 'Loja X' });
    expect(sb).toBe(sa);

    // Depois de carregada, a próxima tela usa a mesma leitura.
    expect(await loadStoreSettings()).toBe(sa);
    expect(fs.onSnapshot).toHaveBeenCalledTimes(1);
  });

  it('acompanha a mudança salva por outra tela', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    const first = loadStoreSettings();
    await flush();
    fs.emit!(snap({ storeName: 'Antes' }));
    expect((await first)?.storeName).toBe('Antes');
    fs.emit!(snap({ storeName: 'Depois' }));
    expect((await loadStoreSettings())?.storeName).toBe('Depois');
  });

  it('espera o servidor quando o cache do aparelho não tem o documento ou está atrasado', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    let done = false;
    const p = loadStoreSettings().then(s => {
      done = true;
      return s;
    });
    await flush();
    fs.emit!(snap(undefined, true));
    fs.emit!(snap({ storeName: 'Do cache' }, true));
    await flush();
    expect(done).toBe(false);
    fs.emit!(snap({ storeName: 'Do servidor' }));
    expect((await p)?.storeName).toBe('Do servidor');
  });

  it('servidor confirmando o mesmo conteúdo do cache libera quem espera, com o mesmo objeto', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    const p = loadStoreSettings();
    await flush();
    fs.emit!(snap({ storeName: 'Igual' }, true));
    fs.emit!(snap({ storeName: 'Igual' }));
    const data = await p;
    expect(data).toEqual({ storeName: 'Igual' });
    fs.emit!(snap({ storeName: 'Igual' }));
    expect(await loadStoreSettings()).toBe(data);
  });

  it('falha avisa quem espera e a próxima tela tenta de novo', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    const p = loadStoreSettings();
    await flush();
    fs.fail!(new Error('sem permissão'));
    await expect(p).rejects.toThrow('sem permissão');

    const again = loadStoreSettings();
    await flush();
    expect(fs.onSnapshot).toHaveBeenCalledTimes(2);
    fs.emit!(snap({ storeName: 'Voltou' }));
    expect((await again)?.storeName).toBe('Voltou');
  });

  it('documento que não existe no servidor chega como undefined', async () => {
    const { loadStoreSettings } = await import('./useStoreSettings');
    const p = loadStoreSettings();
    await flush();
    fs.emit!(snap(undefined));
    expect(await p).toBeUndefined();
  });
});
