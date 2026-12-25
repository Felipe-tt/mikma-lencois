import type { ReturnStatus } from '@/types';

/**
 * De onde cada status da troca pode vir: aprovar ou recusar só a
 * solicitada; concluir (e repor o estoque) só a aprovada. Antes o painel
 * gravava sem reler, e outro aparelho podia concluir uma troca recusada
 * (estoque reposto sem as peças) ou recusar uma já concluída.
 */
const ORIGEM: Partial<Record<ReturnStatus, ReturnStatus>> = {
  aprovada: 'solicitada',
  recusada: 'solicitada',
  concluida: 'aprovada',
};

/** Mensagem para a equipe quando a mudança não vale, ou null. */
export function bloqueioStatusTroca(atual: ReturnStatus | undefined, nova: ReturnStatus): string | null {
  if (atual === nova) {
    return nova === 'concluida' ? 'Essa troca já tinha sido concluída.' : 'Essa troca já estava com esse status.';
  }
  const origem = ORIGEM[nova];
  if (!origem || atual === origem) return null;
  if (nova === 'concluida') return 'Aprove a troca antes de concluir.';
  return 'Essa troca já foi respondida em outro aparelho. Atualize a página.';
}
