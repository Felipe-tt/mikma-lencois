import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatTs } from './format';

describe('datas no horário de Brasília', () => {
  // 01:30 UTC do dia 5 = 22:30 do dia 4 em Brasília.
  const lateNight = '2026-12-05T01:30:00.000Z';

  it('formatDate usa o dia de Brasília, qualquer que seja o fuso da máquina', () => {
    expect(formatDate(lateNight)).toBe('04/12/2026');
  });

  it('formatDateTime mostra a hora de Brasília', () => {
    expect(formatDateTime(lateNight)).toBe('04/12/2026, 22:30');
  });

  it('formatTs aceita Timestamp do Firestore', () => {
    expect(formatTs({ seconds: Date.parse(lateNight) / 1000, nanoseconds: 0 })).toBe('04/12/2026');
  });
});
