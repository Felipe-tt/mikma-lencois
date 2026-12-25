import { describe, it, expect, vi } from 'vitest';

import { tooManyWaitMinutes } from './security';

const retry = vi.hoisted(() => ({ ms: 0 }));
vi.mock('@/lib/platform/rateLimit', () => ({ rateLimit: async () => true, rateLimitRetryAfter: () => retry.ms }));

describe('tooManyWaitMinutes', () => {
  it('arredonda os minutos para cima e manda o Retry-After em segundos', async () => {
    retry.ms = 11 * 60_000 + 1;
    const res = tooManyWaitMinutes('k');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe(String(11 * 60 + 1));
    expect(await res.json()).toEqual({ error: 'Muitas tentativas. Aguarde 12 minutos.' });
  });

  it('usa o singular e aceita outra frase', async () => {
    retry.ms = 30_000;
    const res = tooManyWaitMinutes('k', w => `Aguarde ${w} antes de tentar novamente.`);
    expect(await res.json()).toEqual({ error: 'Aguarde 1 minuto antes de tentar novamente.' });
  });
});
