import { describe, expect, it, vi } from 'vitest';
import { feedPhoto } from './feedPhoto';

describe('feedPhoto', () => {
  it('converte cada foto uma vez só, mesmo com pedidos juntos', async () => {
    const run = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const [a, b] = await Promise.all([feedPhoto('https://x/a.jpg', run), feedPhoto('https://x/a.jpg', run)]);
    const c = await feedPhoto('https://x/a.jpg', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(a).toEqual(new Uint8Array([1, 2, 3]));
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('falha devolve null e não fica guardada', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = vi.fn(async (): Promise<Uint8Array | null> => { throw new Error('foto corrompida'); });
    expect(await feedPhoto('https://x/b.jpg', bad)).toBeNull();
    await Promise.resolve();
    const good = vi.fn(async () => new Uint8Array([9]));
    expect(await feedPhoto('https://x/b.jpg', good)).toEqual(new Uint8Array([9]));
    expect(good).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
});
