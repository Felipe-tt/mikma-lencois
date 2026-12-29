import { describe, expect, it } from 'vitest';

import { ceuEm, nomeDoCeu, SCRIPT_CEU, type Lugar } from './ceu';

const SP = { lat: -23.55, lon: -46.63 };
const POA = { lat: -30.03, lon: -51.23 };
const RECIFE = { lat: -8.05, lon: -34.9 };
const MANAUS = { lat: -3.1, lon: -60.02 };
const em = (iso: string, lugar: Lugar) => ceuEm(Date.parse(iso), lugar);
/** Minuto do dia (UTC-3) em que o sol se põe: centro do disco a -0,83 grau. */
function porDoSol(dia: string, lugar: Lugar) {
  const inicio = Date.parse(`${dia}T12:00:00-03:00`);
  for (let m = 0; m < 600; m++) {
    if (ceuEm(inicio + m * 60_000, lugar).altura < -0.83) return 720 + m;
  }
  throw new Error('o sol não se pôs');
}

describe('posição do sol', () => {
  it('bate com o pôr do sol conhecido de São Paulo, no verão e no inverno', () => {
    expect(Math.abs(porDoSol('2026-12-21', SP) - (18 * 60 + 52))).toBeLessThanOrEqual(3);
    expect(Math.abs(porDoSol('2026-06-21', SP) - (17 * 60 + 28))).toBeLessThanOrEqual(3);
  });
  it('muda com o lugar: no mesmo instante é noite no Recife e ainda dia em Manaus', () => {
    expect(nomeDoCeu(em('2026-12-29T18:00:00-03:00', RECIFE))).toBe('azul');
    expect(nomeDoCeu(em('2026-12-29T18:00:00-03:00', MANAUS))).toBe('tarde');
  });
  it('o inverno do Sul escurece bem antes do verão', () => {
    expect(porDoSol('2026-12-21', POA) - porDoSol('2026-06-21', POA)).toBeGreaterThan(100);
  });
  it('passa por todos os céus na ordem ao longo do dia', () => {
    const nomes: string[] = [];
    for (let m = 0; m < 1440; m += 2) {
      const nome = nomeDoCeu(ceuEm(Date.parse('2026-04-10T00:00:00-03:00') + m * 60_000, SP));
      if (nomes.at(-1) !== nome) nomes.push(nome);
    }
    expect(nomes).toEqual([
      'noite',
      'azul',
      'crepusculo',
      'amanhecer',
      'dia',
      'tarde',
      'entardecer',
      'crepusculo',
      'azul',
      'noite',
    ]);
  });
});

it('o script do <head> decide igual, o ano inteiro e com ou sem lugar guardado', () => {
  for (const lugar of [null, POA, MANAUS]) {
    for (let i = 0; i < 400; i++) {
      const ms = Date.parse('2026-01-01T00:00:00Z') + i * 79_137_000;
      const html = { dataset: {} as Record<string, string> };
      const Hora = class {
        getTime = () => ms;
        getTimezoneOffset = () => 180;
      };
      const guardado = { getItem: () => (lugar ? `${lugar.lat},${lugar.lon}` : null) };
      new Function('Date', 'document', 'sessionStorage', SCRIPT_CEU)(Hora, { documentElement: html }, guardado);
      expect(html.dataset.ceu).toBe(nomeDoCeu(ceuEm(ms, lugar ?? { lat: -23.5, lon: -45 })));
    }
  }
});
