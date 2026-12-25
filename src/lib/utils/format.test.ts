import { describe, expect, it } from 'vitest';

import {
  diaBr,
  formatDate,
  formatDateTime,
  formatQuando,
  formatTs,
  inicioDoDiaBr,
  inicioDoMesBr,
  TIME_ZONE,
} from './format';

describe('datas no horário de Brasília', () => {
  // 01:30 UTC do dia 5 = 22:30 do dia 4 em Brasília.
  const lateNight = '2026-12-05T01:30:00.000Z';

  it('formatDate usa o dia de Brasília, qualquer que seja o fuso da máquina', () => {
    expect(formatDate(lateNight)).toBe('04/12/2026');
  });

  it('formatDateTime mostra a hora de Brasília', () => {
    expect(formatDateTime(lateNight)).toBe('04/12/2026, 22:30');
  });

  it('23h30 em Brasília continua no mesmo dia (em UTC já é o dia seguinte)', () => {
    const tarde = '2026-12-05T02:30:00.000Z'; // 04/12 às 23:30 em Brasília
    expect(formatDate(tarde)).toBe('04/12/2026');
    expect(formatDateTime(tarde)).toBe('04/12/2026, 23:30');
    expect(formatDate(Date.parse(tarde))).toBe('04/12/2026');
    expect(formatDate(new Date(tarde))).toBe('04/12/2026');
    expect(new Date(tarde).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE })).toBe('04/12/2026');
    expect(new Date(tarde).toLocaleDateString('pt-BR', { timeZone: 'UTC' })).toBe('05/12/2026');
  });

  it('formatTs aceita Timestamp do Firestore', () => {
    expect(formatTs({ seconds: Date.parse(lateNight) / 1000, nanoseconds: 0 })).toBe('04/12/2026');
  });
});

describe('formatQuando', () => {
  // 14/12/2026 15:00 em Brasília (18:00 UTC).
  const agora = new Date('2026-12-14T18:00:00Z');
  it('hoje e ontem no horário de Brasília', () => {
    expect(formatQuando('2026-12-14T16:48:00Z', agora)).toBe('hoje às 13:48');
    // 01:30 UTC do dia 14 ainda é dia 13 em Brasília.
    expect(formatQuando('2026-12-14T01:30:00Z', agora)).toBe('ontem às 22:30');
  });
  it('dias antes mostram a data, e o ano só se for outro', () => {
    expect(formatQuando('2026-12-01T13:00:00Z', agora)).toBe('01/12 às 10:00');
    expect(formatQuando('2025-12-01T13:00:00Z', agora)).toBe('01/12/2025 às 10:00');
  });
  it('Timestamp do Firestore e vazio', () => {
    expect(formatQuando({ seconds: Date.parse('2026-12-14T16:48:00Z') / 1000 }, agora)).toBe('hoje às 13:48');
    expect(formatQuando(null, agora)).toBe('-');
  });
});

describe('início do dia e do mês em Brasília', () => {
  it('22h em Brasília ainda é o mesmo dia (já é amanhã em UTC)', () => {
    const agora = new Date('2026-12-17T01:30:00Z'); // 16/12 às 22:30 em Brasília
    expect(diaBr(agora)).toBe('2026-12-16');
    expect(inicioDoDiaBr(agora)).toBe('2026-12-16T03:00:00.000Z');
  });
  it('virada do mês pelo relógio de Brasília', () => {
    expect(inicioDoMesBr(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-01T03:00:00.000Z');
    expect(inicioDoMesBr(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01T03:00:00.000Z');
  });
});
