import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cronUnauthorized } from './cronAuth';

const req = (secret?: string) =>
  new NextRequest('https://mikma.com.br/api/cron/x', secret ? { headers: { 'x-cron-secret': secret } } : {});

describe('cronUnauthorized', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('deixa passar com o segredo certo', () => {
    vi.stubEnv('CRON_SECRET', 'segredo-de-teste');
    expect(cronUnauthorized(req('segredo-de-teste'))).toBeNull();
  });

  it('recusa segredo errado, ausente ou sem segredo configurado', () => {
    vi.stubEnv('CRON_SECRET', 'segredo-de-teste');
    expect(cronUnauthorized(req('segredo-de-tesTE'))?.status).toBe(401);
    expect(cronUnauthorized(req('curto'))?.status).toBe(401);
    expect(cronUnauthorized(req())?.status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect(cronUnauthorized(req(''))?.status).toBe(401);
  });

  it('acento no cabeçalho com o mesmo número de letras: 401, sem lançar', () => {
    vi.stubEnv('CRON_SECRET', 'segredo-de-teste');
    expect(cronUnauthorized(req('segredo-de-test\u00e9'))?.status).toBe(401);
  });
});
