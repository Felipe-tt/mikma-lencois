import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { callApi } from '@/lib/platform/callApi';
import { QUEUED_TEXT, savedOrQueued } from '@/lib/platform/queuedWrite';

import { deletePhotos } from './productPhotos';

/**
 * Espera o produto gravar. Sem sinal, avisa e solta a tela: o botão ficava em
 * "Salvando…" sem fim. As fotos antigas só saem quando o servidor confirma.
 */
export async function settleSave(work: Promise<unknown>, productId: string, removedUrls: string[]): Promise<void> {
  const afterSave = async () => {
    await deletePhotos(removedUrls);
    // A loja mostra o produto atualizado na hora (sem esperar o ISR).
    callApi('/api/painel/revalidate-store', { method: 'POST', body: { productId } }).catch(() => {
      /* best-effort */
    });
  };
  if ((await savedOrQueued(work)) === 'saved') return afterSave();
  work.then(afterSave).catch(err => console.error('[ProductForm] produto na fila:', err));
  await confirmDialog({ message: 'Produto guardado neste aparelho.', detail: QUEUED_TEXT, alertOnly: true });
}
