import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { savedOrQueued } from './queuedWrite';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('servidor respondeu: salvo; recusou: o erro sobe', async () => {
  await expect(savedOrQueued(Promise.resolve())).resolves.toBe('saved');
  await expect(savedOrQueued(Promise.reject(new Error('negado')))).rejects.toThrow('negado');
});

it('sem resposta: solta a tela depois do prazo, logo se já se sabe que não há internet', async () => {
  const never = new Promise(() => {});
  const slow = savedOrQueued(never);
  await vi.advanceTimersByTimeAsync(8_000);
  await expect(slow).resolves.toBe('queued');

  vi.stubGlobal('navigator', { onLine: false });
  const off = savedOrQueued(never);
  await vi.advanceTimersByTimeAsync(500);
  await expect(off).resolves.toBe('queued');
});
