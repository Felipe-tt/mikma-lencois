import { useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

import { compressToWebp } from './compressToWebp';
import type { DraftImage, SavedDraft } from './csvParse';
import type { CsvStaging } from './csvStaging';

// Passo 2: editar, apagar, pôr fotos e publicar os rascunhos salvos.
export function useDraftActions({
  drafts,
  setDrafts,
  setDraftsError,
  setRowBusy,
  setRowError,
  setDeletingAll,
  authedFetch,
}: CsvStaging) {
  const pendingSaves = useRef(new Map<string, Promise<boolean>>());

  // ── Edição / imagens / publicação dos rascunhos salvos ──
  function setBusy(id: string, v: boolean) {
    setRowBusy(p => ({ ...p, [id]: v }));
  }
  function setErr(id: string, v: string) {
    setRowError(p => ({ ...p, [id]: v }));
  }

  function updateDraftLocal(id: string, patch: Partial<SavedDraft>) {
    setDrafts(prev => prev.map(d => (d.id === id ? { ...d, ...patch } : d)));
  }

  // Gravar um campo não trava a linha: travada, o toque em Publicar logo
  // depois de digitar se perdia. Uma gravação por vez em cada rascunho.
  function saveDraftField(draft: SavedDraft): Promise<boolean> {
    const save = (pendingSaves.current.get(draft.id) ?? Promise.resolve(true)).then(() => sendFields(draft));
    pendingSaves.current.set(draft.id, save);
    return save;
  }

  async function sendFields(draft: SavedDraft): Promise<boolean> {
    setErr(draft.id, '');
    try {
      await authedFetch(`/api/painel/catalog-drafts/${draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: draft.name,
          description: draft.description,
          category: draft.category,
          size: draft.size,
          fabric: draft.fabric,
          colorName: draft.colorName,
          colorHex: draft.colorHex,
          priceBRL: draft.priceBRL,
          weightKg: draft.weightKg,
          pieceCount: draft.pieceCount,
        }),
      });
      return true;
    } catch (err) {
      setErr(draft.id, err instanceof Error ? err.message : 'Não salvou essa alteração.');
      return false;
    }
  }

  async function deleteDraft(id: string) {
    const name = drafts.find(d => d.id === id)?.name.trim();
    const { confirmed } = await confirmDialog({
      message: name ? `Apagar o rascunho "${name}"?` : 'Apagar este rascunho?',
      detail: 'As fotos dele também são apagadas.',
      confirmLabel: 'Apagar rascunho',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy(id, true);
    try {
      await authedFetch(`/api/painel/catalog-drafts/${id}`, { method: 'DELETE' });
      setDrafts(prev => prev.filter(d => d.id !== id));
    } catch (err) {
      setErr(id, err instanceof Error ? err.message : 'Não deu pra apagar.');
      setBusy(id, false);
    }
  }

  async function deleteAllDrafts() {
    const targets = drafts.filter(d => d.status !== 'published');
    if (targets.length === 0) return;
    const { confirmed } = await confirmDialog({
      message: `Apagar ${targets.length} rascunho${targets.length !== 1 ? 's' : ''} pendente${targets.length !== 1 ? 's' : ''}?`,
      detail: 'Isso também apaga as imagens já enviadas. Rascunhos já publicados não são afetados.',
      confirmLabel: 'Apagar rascunhos',
      variant: 'danger',
    });
    if (!confirmed) return;

    setDeletingAll(true);
    setDraftsError('');
    const results = await Promise.allSettled(
      targets.map(d => authedFetch(`/api/painel/catalog-drafts/${d.id}`, { method: 'DELETE' })),
    );
    const failedIds = new Set(targets.filter((_, i) => results[i].status === 'rejected').map(d => d.id));
    setDrafts(prev => prev.filter(d => d.status === 'published' || failedIds.has(d.id)));
    if (failedIds.size > 0) {
      setDraftsError(
        `${failedIds.size === 1 ? '1 rascunho não foi apagado' : `${failedIds.size} rascunhos não foram apagados`}, tente de novo.`,
      );
    }
    setDeletingAll(false);
  }

  async function publishDraft(id: string) {
    setBusy(id, true);
    // O último campo ainda pode estar gravando. Se falhou, grava de novo antes.
    const draft = drafts.find(d => d.id === id);
    const saved = await pendingSaves.current.get(id);
    if (saved === false && !(draft && (await saveDraftField(draft)))) {
      setBusy(id, false);
      return;
    }
    setErr(id, '');
    try {
      const data = await authedFetch(`/api/painel/catalog-drafts/${id}/publish`, { method: 'POST' });
      updateDraftLocal(id, { status: 'published', publishedProductId: data.productId });
    } catch (err) {
      setErr(id, err instanceof Error ? err.message : 'Não deu pra publicar, confira os campos obrigatórios.');
    } finally {
      setBusy(id, false);
    }
  }

  async function handleAddImages(draft: SavedDraft, files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(draft.id, true);
    setErr(draft.id, '');
    try {
      const fileArr = Array.from(files);
      const webps = await Promise.all(fileArr.map(f => compressToWebp(f)));

      const { uploads } = (await authedFetch('/api/painel/catalog-drafts/sign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: webps.map(b => ({ contentType: 'image/webp', sizeBytes: b.size })),
        }),
      })) as {
        uploads: Array<{ signedUrl: string; publicUrl: string; destination: string; headers: Record<string, string> }>;
      };

      const responses = await Promise.all(
        webps.map((blob, i) =>
          fetch(uploads[i].signedUrl, {
            method: 'PUT',
            // Os cabeçalhos vêm da rota porque fazem parte da assinatura
            // (inclusive o limite de tamanho que o Storage confere).
            headers: { 'Content-Type': 'image/webp', ...uploads[i].headers },
            body: blob,
          }),
        ),
      );
      // Upload recusado (ex.: maior que o limite) não pode virar foto do rascunho.
      if (responses.some(r => !r.ok)) throw new Error('Não deu pra enviar essas imagens, tente de novo.');

      const newImages: DraftImage[] = uploads.map(u => ({ url: u.publicUrl, path: u.destination }));
      const allImages = [...draft.images, ...newImages];

      await authedFetch(`/api/painel/catalog-drafts/${draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: allImages }),
      });
      updateDraftLocal(draft.id, { images: allImages });
    } catch (err) {
      setErr(draft.id, err instanceof Error ? err.message : 'Não deu pra enviar essas imagens.');
    } finally {
      setBusy(draft.id, false);
    }
  }

  async function removeImage(draft: SavedDraft, imgIdx: number) {
    const allImages = draft.images.filter((_, i) => i !== imgIdx);
    setBusy(draft.id, true);
    try {
      await authedFetch(`/api/painel/catalog-drafts/${draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: allImages }),
      });
      updateDraftLocal(draft.id, { images: allImages });
    } catch (err) {
      setErr(draft.id, err instanceof Error ? err.message : 'Não deu pra remover a imagem.');
    } finally {
      setBusy(draft.id, false);
    }
  }

  const pendingDrafts = drafts.filter(d => d.status !== 'published');
  const publishedDrafts = drafts.filter(d => d.status === 'published');

  return {
    setBusy,
    setErr,
    updateDraftLocal,
    saveDraftField,
    deleteDraft,
    deleteAllDrafts,
    publishDraft,
    handleAddImages,
    removeImage,
    pendingDrafts,
    publishedDrafts,
  };
}

export type DraftActions = ReturnType<typeof useDraftActions>;
