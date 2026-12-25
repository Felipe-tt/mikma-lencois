import { afterEach, describe, expect, it, vi } from 'vitest';

import { waitMinimumResponse } from './minimumResponse';

describe('esperarRespostaMinima', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('espera o que falta até o piso e não espera depois dele', async () => {
    vi.useFakeTimers();
    const started = Date.now();
    let done = false;
    void waitMinimumResponse(started, 800).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(799);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    // Já passou do piso: volta na hora.
    await expect(waitMinimumResponse(started - 1000, 800)).resolves.toBeUndefined();
  });
});
