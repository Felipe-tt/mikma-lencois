import { describe, expect, it } from 'vitest';

import {
  addPause,
  hasLunch,
  rangesError,
  DEFAULT_BUSINESS_HOURS,
  addDays,
  getOpenStatus,
  holidayTimeline,
  nextDispatchWindow,
  parseBusinessHours,
  parseHolidayHours,
  shortTime,
} from './businessHours';

// Horário padrão: seg a sex 08:00-18:00, sáb 08:00-12:00, domingo fechado.
const at = (iso: string) => new Date(iso);

describe('nextDispatchWindow', () => {
  it('aberto com tempo para preparar: sai hoje', () => {
    // quarta 18/11/2026 10:00 em Brasília
    expect(nextDispatchWindow(DEFAULT_BUSINESS_HOURS, at('2026-11-18T13:00:00Z'))).toEqual({
      today: true,
      dayLabel: 'hoje',
      from: null,
      date: '2026-11-18',
    });
  });
  it('antes de abrir: sai hoje, a partir da abertura', () => {
    expect(nextDispatchWindow(DEFAULT_BUSINESS_HOURS, at('2026-11-18T09:30:00Z'))).toEqual({
      today: true,
      dayLabel: 'hoje',
      from: '08:00',
      date: '2026-11-18',
    });
  });
  it('perto de fechar ou de noite: sai no próximo dia aberto', () => {
    // quarta 17:30 (menos de 1h para fechar)
    expect(nextDispatchWindow(DEFAULT_BUSINESS_HOURS, at('2026-11-18T20:30:00Z'))).toEqual({
      today: false,
      dayLabel: 'amanhã',
      from: '08:00',
      date: '2026-11-19',
    });
    // sábado 13:00, domingo fechado: segunda
    expect(nextDispatchWindow(DEFAULT_BUSINESS_HOURS, at('2026-11-21T16:00:00Z'))).toEqual({
      today: false,
      dayLabel: 'segunda',
      from: '08:00',
      date: '2026-11-23',
    });
  });
  it('loja sem nenhum horário: sem previsão', () => {
    const closedDay = Object.fromEntries(
      Object.entries(DEFAULT_BUSINESS_HOURS).map(([k]) => [k, { closed: true, ranges: [] }]),
    ) as unknown as typeof DEFAULT_BUSINESS_HOURS;
    expect(nextDispatchWindow(closedDay, at('2026-11-18T13:00:00Z'))).toBeNull();
  });
});

describe('horário de fim de ano', () => {
  // Igual ao cartaz da loja: sábados 5, 12 e 19 das 8h30 às 12h30 e férias
  // de 21/12 a 03/01, voltando dia 04/01.
  const days: Record<string, { closed: boolean; ranges: Array<{ open: string; close: string }> }> = {};
  for (const d of ['2026-12-05', '2026-12-12', '2026-12-19']) {
    days[d] = { closed: false, ranges: [{ open: '08:30', close: '12:30' }] };
  }
  for (let d = '2026-12-21'; d <= '2027-01-03'; d = addDays(d, 1)) days[d] = { closed: true, ranges: [] };
  const json = JSON.stringify({ on: true, title: '', note: '', days });
  const hours = parseBusinessHours(JSON.stringify(DEFAULT_BUSINESS_HOURS), json);

  it('desligado não muda nada', () => {
    const off = parseBusinessHours(undefined, JSON.stringify({ on: false, days }));
    expect(off.especiais).toBeUndefined();
  });
  it('descarta datas e horários inválidos', () => {
    const h = parseHolidayHours(
      JSON.stringify({
        on: true,
        days: {
          x: { closed: true, ranges: [] },
          '2026-12-24': { closed: false, ranges: [{ open: '25:00', close: '12:00' }] },
          '2026-12-26': { closed: false, ranges: [{ open: '12:00', close: '09:00' }] },
          '2026-12-27': { closed: true, ranges: [{ open: '08:00', close: '09:00' }] },
        },
      }),
    );
    expect(h.days).toEqual({ '2026-12-27': { closed: true, ranges: [] } });
  });
  it('sábado especial abre', () => {
    // sábado 12/12/2026 09:00 em Brasília
    expect(getOpenStatus(hours, 'America/Sao_Paulo', at('2026-12-12T12:00:00Z')).isOpen).toBe(true);
    // sábado 12/12 12:45: fechou às 12:30
    expect(getOpenStatus(hours, 'America/Sao_Paulo', at('2026-12-12T15:45:00Z')).isOpen).toBe(false);
  });
  it('nas férias abre só na volta, com a data', () => {
    expect(getOpenStatus(hours, 'America/Sao_Paulo', at('2026-12-28T13:00:00Z'))).toMatchObject({
      isOpen: false,
      nextChangeLabel: 'Abre dia 04/01 às 08:00',
    });
    expect(nextDispatchWindow(hours, at('2026-12-28T13:00:00Z'))).toEqual({
      today: false,
      dayLabel: 'dia 04/01',
      from: '08:00',
      date: '2027-01-04',
    });
    // sexta 01/01 (3 dias antes da volta): ainda dia da semana
    expect(nextDispatchWindow(hours, at('2027-01-01T13:00:00Z'))).toEqual({
      today: false,
      dayLabel: 'segunda',
      from: '08:00',
      date: '2027-01-04',
    });
  });
  it('linha do tempo junta as férias num bloco com a volta', () => {
    const tiles = holidayTimeline(hours, '2026-12-17');
    expect(tiles.map(t => (t.kind === 'break' ? `${t.from}..${t.to}>${t.back}` : t.date))).toEqual([
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21..2027-01-03>2027-01-04',
      '2027-01-04',
    ]);
    expect(tiles[2]).toMatchObject({ kind: 'day', special: true });
    // domingo sozinho continua um dia fechado, não um bloco
    expect(tiles[3]).toMatchObject({ kind: 'day', hours: { closed: true } });
  });
  it('some depois da volta', () => {
    expect(holidayTimeline(hours, '2027-01-05')).toEqual([]);
    expect(holidayTimeline(hours, '2027-01-04')).toHaveLength(1);
  });
  it('hora curta', () => {
    expect(shortTime('07:15')).toBe('7h15');
    expect(shortTime('18:00')).toBe('18h');
  });
});

describe('linha do tempo no meio das férias', () => {
  const days: Record<string, { closed: boolean; ranges: never[] }> = {};
  for (let d = '2026-12-21'; d <= '2027-01-03'; d = addDays(d, 1)) days[d] = { closed: true, ranges: [] };
  const hours = parseBusinessHours(undefined, JSON.stringify({ on: true, days }));
  it('o bloco segue com o período inteiro', () => {
    expect(holidayTimeline(hours, '2026-12-28')[0]).toEqual({
      kind: 'break',
      from: '2026-12-21',
      to: '2027-01-03',
      back: '2027-01-04',
    });
  });
});

describe('fita começa hoje quando o primeiro dia marcado está perto', () => {
  const hours = parseBusinessHours(
    undefined,
    JSON.stringify({
      on: true,
      days: { '2026-12-12': { closed: false, ranges: [{ open: '08:30', close: '12:30' }] } },
    }),
  );
  it('inclui hoje', () => {
    expect(holidayTimeline(hours, '2026-12-11')[0]).toMatchObject({ kind: 'day', date: '2026-12-11' });
  });
  it('longe demais: começa no primeiro marcado', () => {
    expect(holidayTimeline(hours, '2026-11-20')[0]).toMatchObject({ date: '2026-12-12' });
  });
});

describe('pausa do almoço', () => {
  it('divide o dia em vez de abrir a loja à noite', () => {
    expect(addPause([{ open: '08:00', close: '18:00' }])).toEqual([
      { open: '08:00', close: '12:00' },
      { open: '13:00', close: '18:00' },
    ]);
  });
  it('dia só de manhã ganha outro horário', () => {
    expect(hasLunch([{ open: '08:00', close: '12:00' }])).toBe(false);
    expect(addPause([{ open: '08:00', close: '12:00' }])[1]).toEqual({ open: '13:00', close: '17:00' });
  });
  it('hora vazia ou trocada é erro', () => {
    expect(rangesError([{ open: '', close: '18:00' }])).not.toBe('');
    expect(rangesError([{ open: '18:00', close: '08:00' }])).not.toBe('');
  });
});
