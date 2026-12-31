import { describe, expect, it } from 'vitest';

import {
  dayBr,
  formatDate,
  formatDateTime,
  formatWhen,
  formatTs,
  dayStartBr,
  monthStartBr,
  TIME_ZONE,
  formatDayMonth,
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
    const late = '2026-12-05T02:30:00.000Z'; // 04/12 às 23:30 em Brasília
    expect(formatDate(late)).toBe('04/12/2026');
    expect(formatDateTime(late)).toBe('04/12/2026, 23:30');
    expect(formatDate(Date.parse(late))).toBe('04/12/2026');
    expect(formatDate(new Date(late))).toBe('04/12/2026');
    expect(new Date(late).toLocaleDateString('pt-BR', { timeZone: TIME_ZONE })).toBe('04/12/2026');
    expect(new Date(late).toLocaleDateString('pt-BR', { timeZone: 'UTC' })).toBe('05/12/2026');
  });

  it('formatTs aceita Timestamp do Firestore', () => {
    expect(formatTs({ seconds: Date.parse(lateNight) / 1000, nanoseconds: 0 })).toBe('04/12/2026');
  });
});

describe('formatWhen', () => {
  // 14/12/2026 15:00 em Brasília (18:00 UTC).
  const now = new Date('2026-12-14T18:00:00Z');
  it('hoje e ontem no horário de Brasília', () => {
    expect(formatWhen('2026-12-14T16:48:00Z', now)).toBe('hoje às 13:48');
    // 01:30 UTC do dia 14 ainda é dia 13 em Brasília.
    expect(formatWhen('2026-12-14T01:30:00Z', now)).toBe('ontem às 22:30');
  });
  it('dias antes mostram a data, e o ano só se for outro', () => {
    expect(formatWhen('2026-12-01T13:00:00Z', now)).toBe('01/12 às 10:00');
    expect(formatWhen('2025-12-01T13:00:00Z', now)).toBe('01/12/2025 às 10:00');
  });
  it('Timestamp do Firestore e vazio', () => {
    expect(formatWhen({ seconds: Date.parse('2026-12-14T16:48:00Z') / 1000 }, now)).toBe('hoje às 13:48');
    expect(formatWhen(null, now)).toBe('-');
  });
});

describe('início do dia e do mês em Brasília', () => {
  it('22h em Brasília ainda é o mesmo dia (já é amanhã em UTC)', () => {
    const now = new Date('2026-12-17T01:30:00Z'); // 16/12 às 22:30 em Brasília
    expect(dayBr(now)).toBe('2026-12-16');
    expect(dayStartBr(now)).toBe('2026-12-16T03:00:00.000Z');
  });
  it('virada do mês pelo relógio de Brasília', () => {
    expect(monthStartBr(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-01T03:00:00.000Z');
    expect(monthStartBr(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01T03:00:00.000Z');
  });
});

describe('formatDayMonth', () => {
  it('só a data: aquele dia; com hora: o dia em Brasília; Timestamp do Firestore também', () => {
    expect(formatDayMonth('2026-12-08')).toBe('08/12');
    expect(formatDayMonth('2026-12-09T01:30:00Z')).toBe('08/12');
    expect(formatDayMonth({ seconds: Date.parse('2026-12-08T12:00:00Z') / 1000, nanoseconds: 0 })).toBe('08/12');
  });
  it('sem data (gravação ainda no caminho): vazio', () => {
    expect(formatDayMonth(null)).toBe('');
    expect(formatDayMonth(undefined)).toBe('');
  });
});
