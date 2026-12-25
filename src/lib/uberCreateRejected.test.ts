import { describe, expect, it } from 'vitest';

import { uberCreateRejectedStatus } from './uber-direct';

describe('uberCreateRejectedStatus', () => {
  it('recusa clara (4xx) da criação', () => {
    expect(
      uberCreateRejectedStatus(new Error('Uber Direct create delivery falhou: 400 {"code":"invalid_params"}')),
    ).toBe(400);
    expect(uberCreateRejectedStatus(new Error('Uber Direct create delivery falhou: 409 conflict'))).toBe(409);
  });

  it('resultado incerto: timeout, rede, 5xx ou outra etapa', () => {
    expect(
      uberCreateRejectedStatus(new DOMException('The operation was aborted due to timeout', 'TimeoutError')),
    ).toBeNull();
    expect(uberCreateRejectedStatus(new Error('Uber Direct create delivery falhou: 503 '))).toBeNull();
    expect(uberCreateRejectedStatus(new Error('Uber Direct quote falhou: 400 x'))).toBeNull();
  });
});
