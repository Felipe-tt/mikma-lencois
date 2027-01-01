import type { ReturnStatus } from '@/types';

/**
 * De onde cada status da troca pode vir: aprovar ou recusar só a
 * solicitada; concluir (e repor o estoque) só a aprovada. Antes o painel
 * gravava sem reler, e outro aparelho podia concluir uma troca recusada
 * (estoque reposto sem as peças) ou recusar uma já concluída.
 */
const FROM_STATUS: Partial<Record<ReturnStatus, ReturnStatus>> = {
  aprovada: 'solicitada',
  recusada: 'solicitada',
  concluida: 'aprovada',
};

/** Marca de quem foi aprovada e depois encerrada sem as peças (o status vira "recusada"). */
export const CLOSED_NOTE = 'encerrada';
export const isClosedReturn = (r: { status?: ReturnStatus; note?: string }) =>
  r.status === 'recusada' && r.note === CLOSED_NOTE;

/** Mensagem para a equipe quando a mudança não vale, ou null. */
export function returnStatusBlock(
  current: ReturnStatus | undefined,
  next: ReturnStatus,
  closing = false,
): string | null {
  if (current === next) {
    return next === 'concluida' ? 'Essa troca já tinha sido concluída.' : 'Essa troca já estava com esse status.';
  }
  const requiredFrom = closing ? 'aprovada' : FROM_STATUS[next];
  if (!requiredFrom || current === requiredFrom) return null;
  if (next === 'concluida') return 'Aprove a troca antes de concluir.';
  return 'Essa troca já foi respondida em outro aparelho. Atualize a página.';
}
