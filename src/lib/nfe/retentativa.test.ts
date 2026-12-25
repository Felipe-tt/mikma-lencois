import { describe, expect, it } from 'vitest';

import { MAX_RETENTATIVAS, retentativaNfe } from './retentativa';
import { rejeicaoPassageira } from './sefaz';
import type { NfeRecord } from './types';

const MIN = 60_000;
const agora = Date.parse('2026-12-17T12:00:00Z');
const rec = (extra: Partial<NfeRecord> = {}, minAtras = 0): NfeRecord => ({
  environment: 'producao',
  status: 'erro',
  attempt: 1,
  numero: 7,
  serie: 1,
  chave: '4'.repeat(44),
  passageira: true,
  requestedAt: 'x',
  updatedAt: new Date(agora - minAtras * MIN).toISOString(),
  ...extra,
});

describe('retentativa da NF-e rejeitada por falha passageira', () => {
  it('espera crescente pelo número de tentativas', () => {
    expect(retentativaNfe(rec({}, 5), agora)).toBe('depois');
    expect(retentativaNfe(rec({}, 10), agora)).toBe('agora');
    expect(retentativaNfe(rec({ retentativas: 2 }, 30), agora)).toBe('depois');
    expect(retentativaNfe(rec({ retentativas: 2 }, 40), agora)).toBe('agora');
  });

  it('teto, rejeição de verdade, número de outra nota ou outro status: não tenta', () => {
    expect(retentativaNfe(rec({ retentativas: MAX_RETENTATIVAS }, 9999), agora)).toBeNull();
    expect(retentativaNfe(rec({ passageira: undefined }, 9999), agora)).toBeNull();
    expect(retentativaNfe(rec({ numeroUsado: true }, 9999), agora)).toBeNull();
    expect(retentativaNfe(rec({ status: 'processando' }, 9999), agora)).toBeNull();
    expect(retentativaNfe(undefined, agora)).toBeNull();
  });

  it('consulta do município fora do ar (pendente_dados, sem número): mesma espera e teto', () => {
    const semMunicipio = (extra: Partial<NfeRecord> = {}, minAtras = 0) =>
      rec(
        { status: 'pendente_dados', numero: undefined, serie: undefined, chave: undefined, retentativas: 0, ...extra },
        minAtras,
      );
    expect(retentativaNfe(semMunicipio({}, 5), agora)).toBe('depois');
    expect(retentativaNfe(semMunicipio({}, 10), agora)).toBe('agora');
    expect(retentativaNfe(semMunicipio({ retentativas: MAX_RETENTATIVAS }, 9999), agora)).toBeNull();
    // Faltam dados de verdade (CEP inexistente): não volta sozinha.
    expect(retentativaNfe(semMunicipio({ passageira: undefined }, 9999), agora)).toBeNull();
  });

  it('classifica as rejeições passageiras da SEFAZ', () => {
    expect(rejeicaoPassageira('108', 'Serviço Paralisado Momentaneamente')).toBe(true);
    expect(rejeicaoPassageira('?', 'Rejeição: Erro não catalogado')).toBe(true);
    expect(rejeicaoPassageira('656', 'Rejeição: Consumo Indevido')).toBe(true);
    expect(rejeicaoPassageira('225', 'Rejeição: Falha no Schema XML da NFe')).toBe(false);
    expect(rejeicaoPassageira('539', 'Rejeição: Duplicidade de NF-e, com diferença na Chave de Acesso')).toBe(false);
  });
});
