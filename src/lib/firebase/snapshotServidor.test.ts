import { describe, expect, it } from 'vitest';

import { aguardaServidor, ESPERA_SERVIDOR } from './snapshotServidor';

describe('aguardaServidor', () => {
  it('vazio do cache espera; vazio confirmado pelo servidor é a resposta', () => {
    expect(aguardaServidor(true, { metadata: { fromCache: true } })).toBe(true);
    expect(aguardaServidor(true, { metadata: { fromCache: false } })).toBe(false);
  });

  it('com dados, mostra mesmo vindo do cache', () => {
    expect(aguardaServidor(false, { metadata: { fromCache: true } })).toBe(false);
  });

  it('pede as mudanças de metadados: sem isso a confirmação do servidor não chega', () => {
    expect(ESPERA_SERVIDOR).toEqual({ includeMetadataChanges: true });
  });
});
