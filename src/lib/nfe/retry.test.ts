import { describe, expect, it } from 'vitest';

import { MAX_NFE_RETRIES, nfeRetryState } from './retry';
import { isTransientRejection } from './sefaz';
import type { NfeRecord } from './types';

const MIN = 60_000;
const now = Date.parse('2026-12-17T12:00:00Z');
const rec = (extra: Partial<NfeRecord> = {}, minutesAgo = 0): NfeRecord => ({
  environment: 'producao',
  status: 'erro',
  attempt: 1,
  numero: 7,
  serie: 1,
  chave: '4'.repeat(44),
  passageira: true,
  requestedAt: 'x',
  updatedAt: new Date(now - minutesAgo * MIN).toISOString(),
  ...extra,
});

describe('retentativa da NF-e rejeitada por falha passageira', () => {
  it('espera crescente pelo número de tentativas', () => {
    expect(nfeRetryState(rec({}, 5), now)).toBe('depois');
    expect(nfeRetryState(rec({}, 10), now)).toBe('agora');
    expect(nfeRetryState(rec({ retentativas: 2 }, 30), now)).toBe('depois');
    expect(nfeRetryState(rec({ retentativas: 2 }, 40), now)).toBe('agora');
  });

  it('teto, rejeição de verdade, número de outra nota ou outro status: não tenta', () => {
    expect(nfeRetryState(rec({ retentativas: MAX_NFE_RETRIES }, 9999), now)).toBeNull();
    expect(nfeRetryState(rec({ passageira: undefined }, 9999), now)).toBeNull();
    expect(nfeRetryState(rec({ numeroUsado: true }, 9999), now)).toBeNull();
    expect(nfeRetryState(rec({ status: 'processando' }, 9999), now)).toBeNull();
    expect(nfeRetryState(undefined, now)).toBeNull();
  });

  it('consulta do município fora do ar (pendente_dados, sem número): mesma espera e teto', () => {
    const noMunicipality = (extra: Partial<NfeRecord> = {}, minutesAgo = 0) =>
      rec(
        { status: 'pendente_dados', numero: undefined, serie: undefined, chave: undefined, retentativas: 0, ...extra },
        minutesAgo,
      );
    expect(nfeRetryState(noMunicipality({}, 5), now)).toBe('depois');
    expect(nfeRetryState(noMunicipality({}, 10), now)).toBe('agora');
    expect(nfeRetryState(noMunicipality({ retentativas: MAX_NFE_RETRIES }, 9999), now)).toBeNull();
    // Faltam dados de verdade (CEP inexistente): não volta sozinha.
    expect(nfeRetryState(noMunicipality({ passageira: undefined }, 9999), now)).toBeNull();
  });

  it('classifica as rejeições passageiras da SEFAZ', () => {
    expect(isTransientRejection('108', 'Serviço Paralisado Momentaneamente')).toBe(true);
    expect(isTransientRejection('?', 'Rejeição: Erro não catalogado')).toBe(true);
    expect(isTransientRejection('656', 'Rejeição: Consumo Indevido')).toBe(true);
    expect(isTransientRejection('225', 'Rejeição: Falha no Schema XML da NFe')).toBe(false);
    expect(isTransientRejection('539', 'Rejeição: Duplicidade de NF-e, com diferença na Chave de Acesso')).toBe(false);
  });
});
