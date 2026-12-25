import type { NfeRecord } from './types';

/**
 * Nota de venda rejeitada por falha passageira da SEFAZ (serviço paralisado,
 * erro não catalogado) ou parada porque a consulta do município do CEP falhou
 * (fora do ar, tempo esgotado): o cron tenta de novo sozinho, com espera
 * crescente, até este total. Depois disso a equipe é avisada e decide no painel.
 */
export const MAX_NFE_RETRIES = 5;
const WAIT_MINUTES = [10, 20, 40, 80, 160];

/**
 * 'agora': já pode tentar de novo; 'depois': ainda na espera (fica na fila);
 * null: não é retentativa automática (rejeição de verdade ou teto atingido).
 */
export function nfeRetryState(rec: NfeRecord | undefined, now = Date.now()): 'agora' | 'depois' | null {
  if (!rec || !rec.passageira) return null;
  // Rejeitada na SEFAZ: reenvia a mesma chave. Sem município: nenhum número usado ainda.
  const sefaz = rec.status === 'erro' && !!rec.chave && !!rec.numero && !rec.numeroUsado;
  if (!sefaz && rec.status !== 'pendente_dados') return null;
  const attempts = rec.retentativas ?? 0;
  if (attempts >= MAX_NFE_RETRIES) return null;
  const wait = WAIT_MINUTES[Math.min(attempts, WAIT_MINUTES.length - 1)] * 60_000;
  const since = Date.parse(rec.updatedAt);
  return Number.isFinite(since) && now - since < wait ? 'depois' : 'agora';
}
