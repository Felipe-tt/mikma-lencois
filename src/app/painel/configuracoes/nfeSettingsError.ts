import { SIMPLES_ACTIVITY_CODES, percent } from '@/lib/nfe/config';
import type { StoreSettings } from '@/lib/settings/storeSettings';

// Campos da NF-e que, errados, cairiam calados no padrão (ou travariam a
// emissão): melhor avisar ao salvar.
export function nfeSettingsError(s: StoreSettings): string {
  const t = (v?: string) => (v ?? '').trim();
  if (s.nfeCrt !== undefined && s.nfeCrt !== 1 && s.nfeCrt !== 4) {
    return 'Regime (CRT): o site só emite para 1 (Simples Nacional) ou 4 (MEI).';
  }
  if (t(s.nfeRtcInicio) && !/^\d{4}-\d{2}-\d{2}$/.test(t(s.nfeRtcInicio))) {
    return 'Data de início do IBS e da CBS inválida.';
  }
  if (t(s.nfeCAtivSN) && !SIMPLES_ACTIVITY_CODES.includes(t(s.nfeCAtivSN))) {
    return `Atividade do Simples (cAtivSN) inválida: use ${SIMPLES_ACTIVITY_CODES.join(', ')}.`;
  }
  if (t(s.nfeRtcCst) && !/^\d{3}$/.test(t(s.nfeRtcCst))) return 'O CST do IBS e da CBS precisa ter 3 dígitos.';
  if (t(s.nfeRtcClassTrib) && !/^\d{6}$/.test(t(s.nfeRtcClassTrib))) {
    return 'A classificação tributária (cClassTrib) precisa ter 6 dígitos.';
  }
  const pct: Array<[string | undefined, string]> = [
    [s.nfePIBSSN, 'Alíquota do IBS'],
    [s.nfePCBSSN, 'Alíquota da CBS'],
    [s.nfeTributosAprox, 'Percentual de tributos aproximados'],
  ];
  for (const [v, fieldLabel] of pct) {
    if (t(v) && percent(v) === null) return `${fieldLabel} inválida: use um número de 0 a 99,9999, com até 4 casas.`;
  }
  return '';
}
