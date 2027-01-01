import { parseBusinessHours, rangesError, WEEKDAYS } from '@/lib/content/businessHours';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { isValidCep } from '@/lib/shared/masks';

/** O que impede de salvar: sem isto a loja aparecia fechada o dia todo, ou o frete parava. */
export function formProblem(s: Pick<StoreSettings, 'originCep' | 'businessHours'>, cepBefore: string): string | null {
  if (!s.originCep && cepBefore) {
    return 'Falta o CEP de onde saem os pedidos (em Entrega). Sem ele o frete não é calculado.';
  }
  if (s.originCep && !isValidCep(s.originCep)) {
    return 'CEP de onde saem os pedidos (em Entrega) incompleto, confira antes de salvar.';
  }
  const hours = parseBusinessHours(s.businessHours);
  for (const { key, label } of WEEKDAYS) {
    const error = hours[key].closed || hours[key].ranges.length === 0 ? null : rangesError(hours[key].ranges);
    if (error) return `Horário de ${label.toLowerCase()}: ${error}`;
  }
  return null;
}
