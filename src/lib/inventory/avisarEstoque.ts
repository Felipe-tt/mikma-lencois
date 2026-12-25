import { callApi } from '@/lib/platform/callApi';

/**
 * O painel mexeu no estoque direto pelo Firestore: pede ao servidor para
 * limpar o cache da página desses produtos (ver lib/inventory/revalidarEstoque.ts).
 * Melhor esforço e sem esperar: uma falha só deixa a página com o número
 * antigo até o cache vencer sozinho.
 */
export function avisarEstoque(productIds: Iterable<string | null | undefined>): void {
  const estoque = [...new Set(productIds)].filter((id): id is string => typeof id === 'string' && id.length > 0);
  if (estoque.length === 0) return;
  callApi('/api/painel/revalidate-store', { method: 'POST', body: { estoque } }).catch(() => {});
}
