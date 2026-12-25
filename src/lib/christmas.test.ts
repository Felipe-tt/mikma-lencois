import { describe, expect, it } from 'vitest';

import { christmasCountdownText, daysUntilChristmas } from './christmas';

// Meia-noite e meia em Brasília (UTC-3) é 03:30 UTC.
const br = (iso: string) => Date.parse(`${iso}T03:30:00Z`);

describe('daysUntilChristmas', () => {
  it('conta os dias de calendário no horário de Brasília', () => {
    expect(daysUntilChristmas(br('2026-12-07'))).toBe(18);
    expect(daysUntilChristmas(br('2026-12-24'))).toBe(1);
    expect(daysUntilChristmas(br('2026-12-25'))).toBe(0);
  });
  it('22h do dia 24 em Brasília ainda é véspera (já é dia 25 em UTC)', () => {
    expect(daysUntilChristmas(Date.parse('2026-12-25T01:00:00Z'))).toBe(1);
  });
  it('depois do Natal conta para o do ano seguinte', () => {
    expect(daysUntilChristmas(br('2026-12-26'))).toBe(364);
  });
});

describe('christmasCountdownText', () => {
  it('fala do jeito certo em cada dia', () => {
    expect(christmasCountdownText(br('2026-12-07'))).toBe('Faltam 18 dias para o Natal');
    expect(christmasCountdownText(br('2026-12-24'))).toBe('Amanhã é Natal');
    expect(christmasCountdownText(br('2026-12-25'))).toBe('Feliz Natal!');
    expect(christmasCountdownText(br('2026-12-30'))).toBe('Boas festas');
  });
});
