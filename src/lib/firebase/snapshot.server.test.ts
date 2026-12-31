import { afterEach, describe, expect, it, vi } from 'vitest';

import { awaitsServer, emptyGate, WAIT_FOR_SERVER } from './snapshot.server';

describe('awaitsServer', () => {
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

describe('emptyGate', () => {
  const cache = { metadata: { fromCache: true } };
  const server = { metadata: { fromCache: false } };
  afterEach(() => vi.useRealTimers());

  it('vazio só do aparelho: segura e, sem resposta, avisa que não carregou', () => {
    vi.useFakeTimers();
    const fail = vi.fn();
    const gate = emptyGate(fail, 1_000);
    expect(gate.holds(true, cache)).toBe(true);
    vi.advanceTimersByTime(999);
    expect(fail).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('o servidor confirmou, chegaram dados ou a tela fechou: nada de aviso', () => {
    vi.useFakeTimers();
    const fail = vi.fn();
    const gate = emptyGate(fail, 1_000);
    gate.holds(true, cache);
    expect(gate.holds(false, cache)).toBe(false);
    gate.holds(true, cache);
    gate.stop();
    vi.advanceTimersByTime(5_000);
    gate.holds(true, cache);
    expect(gate.holds(true, server)).toBe(false);
    // A internet caiu depois: o vazio confirmado continua valendo.
    expect(gate.holds(true, cache)).toBe(false);
    vi.advanceTimersByTime(5_000);
    expect(fail).not.toHaveBeenCalled();
  });
});
