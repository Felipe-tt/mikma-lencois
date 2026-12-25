import { describe, expect, it } from 'vitest';

import { parseBusinessHours } from '@/lib/content/businessHours';

import { holidayNotice } from './fimDeAnoTexto';

// Semana padrão (seg a sex 8h às 18h, sáb 8h às 12h). Fim de ano: dia 24
// das 8h às 12h e férias de 25/12 a 03/01, volta segunda, 04/01.
const days: Record<string, unknown> = { '2026-12-24': { closed: false, ranges: [{ open: '08:00', close: '12:00' }] } };
for (let d = Date.UTC(2026, 11, 25); d <= Date.UTC(2027, 0, 3); d += 86_400_000) {
  days[new Date(d).toISOString().slice(0, 10)] = { closed: true, ranges: [] };
}
const hours = parseBusinessHours(undefined, JSON.stringify({ on: true, title: '', note: '', days }));
const at = (iso: string) => new Date(iso);

describe('aviso de fim de ano', () => {
  it('antes das férias: aberto agora, quando fecha, quando volta e o dia especial', () => {
    const n = holidayNotice(hours, at('2026-12-22T10:00:00-03:00'))!;
    expect(n.now).toBe('Estamos abertos agora até as 18h.');
    expect(n.season).toBe(
      'Vamos sair de férias coletivas de 25 de dezembro a 3 de janeiro. Voltamos na segunda, 4 de janeiro, das 8h às 18h.',
    );
    expect(n.orders).toBe(
      'O site continua recebendo pedidos. Os feitos durante as férias saem a partir de segunda, 4 de janeiro.',
    );
    expect(n.days).toEqual([
      { date: '2026-12-24', label: 'Quinta, 24 de dezembro', hours: '8h às 12h', closed: false },
    ]);
  });

  it('de noite: diz quando abre de novo', () => {
    expect(holidayNotice(hours, at('2026-12-22T20:00:00-03:00'))!.now).toBe(
      'Agora estamos fechados. Abrimos amanhã às 8h.',
    );
  });

  it('dia 24 depois do meio-dia: não repete a volta, que já está na frase das férias', () => {
    const n = holidayNotice(hours, at('2026-12-24T13:00:00-03:00'))!;
    expect(n.now).toBe('Agora estamos fechados.');
    expect(n.days.map(d => d.label)).toEqual(['Hoje, 24 de dezembro']);
  });

  it('folhinha: dia da volta com o horário', () => {
    const n = holidayNotice(hours, at('2026-12-28T10:00:00-03:00'))!;
    expect(n.days).toEqual([]);
    expect(n.back).toEqual({ date: '2027-01-04', day: 4, month: 'janeiro', weekday: 'segunda', ranges: ['8h às 18h'] });
  });

  it('no meio das férias: até quando, a volta e os pedidos', () => {
    const n = holidayNotice(hours, at('2026-12-29T15:00:00-03:00'))!;
    expect(n.now).toBe('');
    expect(n.season).toBe(
      'Estamos de férias coletivas até domingo, 3 de janeiro. Voltamos na segunda, 4 de janeiro, das 8h às 18h.',
    );
    expect(n.orders).toBe('O site continua recebendo pedidos. Os feitos agora saem a partir de segunda, 4 de janeiro.');
    expect(n.days).toEqual([]);
  });

  it('véspera da volta: "amanhã"', () => {
    const n = holidayNotice(hours, at('2027-01-03T10:00:00-03:00'))!;
    expect(n.season).toContain('Voltamos amanhã, 4 de janeiro, das 8h às 18h.');
    expect(n.orders).toContain('a partir de amanhã, 4 de janeiro');
  });

  it('compras pausadas no painel: não promete pedido', () => {
    expect(holidayNotice(hours, at('2026-12-29T15:00:00-03:00'), undefined, true)!.orders).toBe(
      'As compras pelo site estão pausadas neste período.',
    );
  });

  it('só dias especiais, sem férias: lista os dias e o resto segue normal', () => {
    const only = parseBusinessHours(
      undefined,
      JSON.stringify({
        on: true,
        days: {
          '2026-12-24': { closed: false, ranges: [{ open: '08:00', close: '12:00' }] },
          '2026-12-25': { closed: true, ranges: [] },
        },
      }),
    );
    const n = holidayNotice(only, at('2026-12-23T09:00:00-03:00'))!;
    expect(n.now).toBe('Estamos abertos agora até as 18h.');
    expect(n.season).toBe('');
    expect(n.orders).toBe(
      'Os pedidos pelo site seguem normalmente. Retirada na loja e entrega expressa respeitam esse horário.',
    );
    expect(n.days.map(d => `${d.label}: ${d.hours}`)).toEqual([
      'Amanhã, 24 de dezembro: 8h às 12h',
      'Sexta, 25 de dezembro: fechado',
    ]);
  });

  it('pausa de almoço: diz quando volta no mesmo dia', () => {
    const almoco = parseBusinessHours(
      JSON.stringify(
        Object.fromEntries(
          ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(k => [
            k,
            {
              closed: false,
              ranges: [
                { open: '07:15', close: '11:45' },
                { open: '13:00', close: '17:00' },
              ],
            },
          ]),
        ),
      ),
      JSON.stringify({ on: true, days: { '2026-12-31': { closed: true, ranges: [] } } }),
    );
    expect(holidayNotice(almoco, at('2026-12-30T09:00:00-03:00'))!.now).toBe(
      'Estamos abertos agora até as 11h45 e voltamos às 13h.',
    );
  });

  it('passou a volta: some', () => {
    expect(holidayNotice(hours, at('2027-01-05T10:00:00-03:00'))).toBeNull();
  });
});
