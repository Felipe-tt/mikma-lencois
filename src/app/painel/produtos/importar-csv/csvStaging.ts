import { useState, useRef, useEffect, useCallback } from 'react';

import { auth } from '@/lib/firebase/client';
import { parseBRL } from '@/lib/shared/parseBRL';
import { plural } from '@/lib/shared/plural';

import { batchProblem, FIELD_RULES } from './batchProblem';
import { decodeCsv, parseGenericCsv, type StagingItem, type SavedDraft } from './csvParse';

// Passo 1: CSV lido no aparelho, conferido e salvo como rascunhos.
export function useCsvStaging() {
  // ── Passo 1: CSV → staging local (ainda não salvo) ──
  const [csvError, setCsvError] = useState('');
  const [csvFileName, setCsvFileName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [staging, setStaging] = useState<StagingItem[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);

  // ── Rascunhos já salvos (persistem entre sessões) ──
  const [drafts, setDrafts] = useState<SavedDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [draftsError, setDraftsError] = useState('');
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [deletingAll, setDeletingAll] = useState(false);

  // Buffer de texto "cru" pros campos de preço/peso enquanto o usuário digita.
  // Sem isso, o input fica preso ao valor numérico já formatado e a vírgula
  // digitada (ex.: "0,275") some a cada tecla antes de terminar de digitar.
  const [priceTextById, setPriceTextById] = useState<Record<string, string>>({});
  const [weightTextById, setWeightTextById] = useState<Record<string, string>>({});
  // Id do rascunho sobre o qual um arquivo está sendo arrastado agora -
  // só usado pra destacar visualmente a área de soltar a imagem.
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  async function authedFetch(url: string, init: RequestInit) {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('Sessão expirada. Atualize a página e entre novamente.');
    const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) {
      if (typeof data?.error === 'string') throw new Error(data.error);
      const field = Object.keys(data?.error?.fieldErrors ?? {})[0];
      throw new Error(FIELD_RULES[field] ?? 'Não salvou. Confira os campos e a internet e tente de novo.');
    }
    return data;
  }

  const fetchDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    setDraftsError('');
    try {
      const data = await authedFetch('/api/painel/catalog-drafts', { method: 'GET' });
      setDrafts((data.drafts ?? []) as SavedDraft[]);
    } catch (err) {
      setDraftsError(err instanceof Error ? err.message : 'Não deu pra carregar os rascunhos.');
    } finally {
      setLoadingDrafts(false);
    }
  }, []);

  // Busca os dados ao abrir (e quando o filtro muda): carregar do servidor é o uso certo de um effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega os rascunhos do servidor
    fetchDrafts();
  }, [fetchDrafts]);

  function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError('');
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const text = decodeCsv(reader.result as ArrayBuffer);
        const { items, skipped } = await parseGenericCsv(text);
        if (items.length === 0) {
          setCsvError(
            'Não achamos nenhum produto nessa planilha. Confira se ela tem uma coluna com o nome do produto.',
          );
          return;
        }
        setStaging(prev => [...prev, ...items]);
        if (skipped > 0) setCsvError(`${plural(skipped, 'linha ignorada', 'linhas ignoradas')} por não ter nome.`);
      } catch (err) {
        setCsvError(
          err instanceof Error
            ? err.message
            : 'Não deu para ler esse arquivo. Salve a planilha como CSV e tente de novo.',
        );
      }
    };
    reader.onerror = () => setCsvError('Não foi possível ler esse arquivo.');
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  }

  function updateStaging(idx: number, patch: Partial<StagingItem>) {
    setStaging(prev => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }
  function removeStaging(idx: number) {
    setStaging(prev => prev.filter((_, i) => i !== idx));
  }

  async function saveStagingAsDrafts() {
    if (staging.length === 0 || savingBatch) return;
    setSavingBatch(true);
    setCsvError('');
    try {
      const items = staging.map(it => ({
        name: it.name,
        description: it.description,
        category: it.category,
        size: it.size,
        fabric: it.fabric,
        colorName: it.colorName,
        colorHex: it.colorHex,
        priceBRL: it.priceInput && Number.isFinite(parseBRL(it.priceInput)) ? parseBRL(it.priceInput) : null,
        weightKg: it.weightInput ? parseFloat(it.weightInput.replace(',', '.')) : null,
        pieceCount: it.pieceCountInput ? parseInt(it.pieceCountInput, 10) : null,
        sourceRaw: it.sourceRaw,
      }));
      const problem = batchProblem(items);
      if (problem) {
        setCsvError(problem);
        return;
      }
      await authedFetch('/api/painel/catalog-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      setStaging([]);
      setCsvFileName('');
      await fetchDrafts();
    } catch (err) {
      setCsvError(
        err instanceof Error ? err.message : 'Não deu para salvar. Confira a internet e toque em Salvar de novo.',
      );
    } finally {
      setSavingBatch(false);
    }
  }

  return {
    csvError,
    setCsvError,
    csvFileName,
    setCsvFileName,
    fileInputRef,
    staging,
    setStaging,
    savingBatch,
    setSavingBatch,
    drafts,
    setDrafts,
    loadingDrafts,
    setLoadingDrafts,
    draftsError,
    setDraftsError,
    rowBusy,
    setRowBusy,
    rowError,
    setRowError,
    deletingAll,
    setDeletingAll,
    priceTextById,
    setPriceTextById,
    weightTextById,
    setWeightTextById,
    dragOverId,
    setDragOverId,
    authedFetch,
    fetchDrafts,
    handleCsvUpload,
    updateStaging,
    removeStaging,
    saveStagingAsDrafts,
  };
}

export type CsvStaging = ReturnType<typeof useCsvStaging>;
