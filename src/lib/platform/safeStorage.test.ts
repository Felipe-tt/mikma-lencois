import { afterEach, describe, expect, it, vi } from 'vitest';

import { readLocal, writeLocal } from './safeStorage';

describe('safeStorage com os dados do site bloqueados', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('não lança: leitura volta null e escrita é ignorada', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('bloqueado', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('bloqueado', 'SecurityError');
      },
    });
    expect(readLocal('x')).toBeNull();
    expect(() => writeLocal('x', '1')).not.toThrow();
  });

  it('com storage normal, lê o que gravou', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    });
    writeLocal('tema', 'dark');
    expect(readLocal('tema')).toBe('dark');
  });
});
