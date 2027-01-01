import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchDoc } from './lazyDb';

interface Snap {
  exists: () => boolean;
  data: () => unknown;
  metadata: { fromCache: boolean };
}
const sdk = vi.hoisted(() => ({ emit: (_s: unknown) => {} }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  onSnapshot: (_ref: unknown, _opts: unknown, next: (s: unknown) => void) => {
    sdk.emit = next;
    return () => {};
  },
}));
vi.mock('@/lib/firebase/db', () => ({ db: {} }));

const snap = (data: unknown, fromCache: boolean): Snap => ({
  exists: () => data !== undefined,
  data: () => data,
  metadata: { fromCache },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('watchDoc com confirmEmpty', () => {
  it('vazio só do aparelho não é resposta: avisa a falha, e a lista entra quando o sinal volta', async () => {
    const onData = vi.fn();
    const onError = vi.fn();
    watchDoc(['wishlists', 'u1'], onData, onError, true);
    await vi.advanceTimersByTimeAsync(0);
    sdk.emit(snap(undefined, true));
    expect(onData).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(onError).toHaveBeenCalledOnce();
    sdk.emit(snap({ productIds: ['p1'] }, false));
    expect(onData).toHaveBeenCalledWith({ productIds: ['p1'] });
  });
  it('vazio confirmado pelo servidor vale', async () => {
    const onData = vi.fn();
    watchDoc(['wishlists', 'u1'], onData, undefined, true);
    await vi.advanceTimersByTimeAsync(0);
    sdk.emit(snap(undefined, false));
    expect(onData).toHaveBeenCalledWith(undefined);
  });
});
