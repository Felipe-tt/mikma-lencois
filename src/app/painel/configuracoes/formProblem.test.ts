import { describe, expect, it } from 'vitest';

import { DEFAULT_BUSINESS_HOURS, serializeBusinessHours, type TimeRange } from '@/lib/content/businessHours';

import { formProblem } from './formProblem';

const hours = (ranges: TimeRange[]) =>
  serializeBusinessHours({ ...DEFAULT_BUSINESS_HOURS, tue: { closed: false, ranges } });
const ok = hours([{ open: '08:00', close: '18:00' }]);

describe('antes de salvar as configurações', () => {
  it('tudo certo passa', () => {
    expect(formProblem({ originCep: '89042-300', businessHours: ok }, '89042300')).toBeNull();
  });
  it('CEP apagado ou pela metade não passa; loja que nunca teve CEP salva o resto', () => {
    expect(formProblem({ originCep: '', businessHours: ok }, '89042300')).toContain('CEP');
    expect(formProblem({ originCep: '8904', businessHours: ok }, '')).toContain('incompleto');
    expect(formProblem({ originCep: '', businessHours: ok }, '')).toBeNull();
  });
  it('horário trocado diz o dia', () => {
    const bad = hours([{ open: '18:00', close: '08:00' }]);
    expect(formProblem({ originCep: '89042300', businessHours: bad }, '89042300')).toMatch(/^Horário de terça-feira/);
  });
});
