import { describe, expect, it } from 'vitest';

import { awaitsServer, WAIT_FOR_SERVER } from './snapshot.server';

describe('aguardaServidor', () => {
  it('vazio do cache espera; vazio confirmado pelo servidor é a resposta', () => {
    expect(awaitsServer(true, { metadata: { fromCache: true } })).toBe(true);
    expect(awaitsServer(true, { metadata: { fromCache: false } })).toBe(false);
  });

  it('com dados, mostra mesmo vindo do cache', () => {
    expect(awaitsServer(false, { metadata: { fromCache: true } })).toBe(false);
  });

  it('pede as mudanças de metadados: sem isso a confirmação do servidor não chega', () => {
    expect(WAIT_FOR_SERVER).toEqual({ includeMetadataChanges: true });
  });
});
