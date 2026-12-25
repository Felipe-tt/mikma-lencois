'use client';

import Link from 'next/link';
import { useState, useRef, useEffect, useCallback } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconAlert, IconCamera, IconCheck, IconTrash, IconX } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { Thumb } from '@/components/ui/Thumb';
import { CATEGORIES, SIZES, SIZE_LABEL, FABRICS } from '@/lib/catalog/productOptions';
import { auth } from '@/lib/firebase/client';
import { parseBRL, priceInputFromText } from '@/lib/shared/parseBRL';
import { plural } from '@/lib/shared/plural';

// ── Tipos ────────────────────────────────────────────────────────────────
interface DraftImage {
  url: string;
  path: string;
}

interface StagingItem {
  localId: string;
  name: string;
  description: string;
  category: string;
  size: string;
  fabric: string;
  colorName: string;
  colorHex: string;
  priceInput: string;
  weightInput: string;
  pieceCountInput: string;
  sourceRaw: string;
}

interface SavedDraft {
  id: string;
  name: string;
  description: string;
  category: string;
  size: string;
  fabric: string;
  colorName: string;
  colorHex: string;
  priceBRL: number | null;
  weightKg: number | null;
  pieceCount: number | null;
  images: DraftImage[];
  sourceRaw: string;
  status: 'draft' | 'published';
  publishedProductId?: string;
}

// Fronha não tem tamanho de cama, é peça única, então escondemos o select
// de tamanho pra essa categoria (o publish já força 'unico' por trás).
function isSizelessCategory(category: string): boolean {
  return category.trim().toLowerCase() === 'fronhas';
}

// ── CSV genérico: aceita praticamente qualquer cabeçalho, pareando por
// aliases em vez de exigir um formato fixo (cada catálogo de fornecedor/
// planilha exporta com nomes de coluna diferentes). ──────────────────────
const HEADER_ALIASES: Record<string, string[]> = {
  name: ['nome', 'name', 'produto', 'título', 'titulo', 'title', 'item'],
  category: ['categoria', 'category'],
  size: ['tamanho', 'size'],
  color: ['cor', 'cor_variante', 'color', 'variante', 'variação', 'variacao'],
  price: ['preco_brl', 'preço', 'preco', 'price', 'valor', 'preço_brl'],
  description: ['observacao', 'observação', 'descricao', 'descrição', 'description', 'desc', 'obs'],
  fabric: ['tecido', 'fabric', 'material'],
  weight: ['peso', 'peso_kg', 'weight', 'weightkg'],
  pieces: ['pecas', 'peças', 'qtd_pecas', 'quantidade_pecas', 'pieces', 'piececount'],
};

function findColumn(headers: string[], aliases: string[]): string | null {
  const normalized = headers.map(h => h.trim().toLowerCase());
  for (const alias of aliases) {
    const idx = normalized.indexOf(alias);
    if (idx !== -1) return headers[idx];
  }
  return null;
}

/**
 * Peso do CSV no formato brasileiro ("0,275", "1.5"): com vírgula, o ponto
 * é milhar. Devolve NaN se não houver número. Preço usa priceInputFromText.
 */
function readDecimalBR(raw: string | undefined): number {
  const cleaned = (raw ?? '').replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return NaN;
  if (!cleaned.includes(',')) return parseFloat(cleaned);
  return parseFloat(cleaned.includes('.') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(',', '.'));
}

// Peso em kg precisa de até 3 casas decimais (ex.: 0,275 kg = 275 g), sem
// as 2 casas fixas do preço, que arredondariam 0,275 para 0,28.
function parseWeightBR(raw: string | undefined): string {
  const value = readDecimalBR(raw);
  return Number.isFinite(value) && value > 0 ? String(value).replace('.', ',') : '';
}

/** Tenta adivinhar o tamanho (enum da loja) a partir de um texto livre do CSV. */
function guessSize(raw: string): string {
  const low = raw.toLowerCase();
  if (low.includes('berço') || low.includes('berco')) return 'berco';
  if (low.includes('king')) return 'king';
  if (low.includes('queen')) return 'queen';
  if (low.includes('casal')) return 'casal';
  if (low.includes('solteiro')) return 'solteiro';
  return '';
}

/** Tenta adivinhar a quantidade de peças a partir de texto tipo "3pçs", "2 pçs". */
function guessPieceCount(raw: string): string {
  const m = raw.match(/(\d+)\s*p[çc]s/i);
  return m ? m[1] : '';
}

let localIdCounter = 0;
function nextLocalId() {
  localIdCounter += 1;
  return `staging-${Date.now()}-${localIdCounter}`;
}

// O papaparse só baixa quando alguém escolhe um arquivo.
async function parseGenericCsv(csvText: string): Promise<{ items: StagingItem[]; skipped: number }> {
  const { default: Papa } = await import('papaparse');
  const parsed = Papa.parse<Record<string, string>>(csvText, { header: true, skipEmptyLines: true });
  const headers = parsed.meta.fields ?? [];
  const nameCol = findColumn(headers, HEADER_ALIASES.name) ?? findColumn(headers, HEADER_ALIASES.category);
  const categoryCol = findColumn(headers, HEADER_ALIASES.category);
  const sizeCol = findColumn(headers, HEADER_ALIASES.size);
  const colorCol = findColumn(headers, HEADER_ALIASES.color);
  const priceCol = findColumn(headers, HEADER_ALIASES.price);
  const descCol = findColumn(headers, HEADER_ALIASES.description);
  const fabricCol = findColumn(headers, HEADER_ALIASES.fabric);
  const weightCol = findColumn(headers, HEADER_ALIASES.weight);
  const piecesCol = findColumn(headers, HEADER_ALIASES.pieces);

  if (!nameCol) {
    throw new Error('Não encontrei uma coluna de nome/categoria/produto no CSV. Confira o cabeçalho do arquivo.');
  }

  let skipped = 0;
  const items: StagingItem[] = [];
  parsed.data.forEach(row => {
    const rawName = nameCol ? (row[nameCol] ?? '').trim() : '';
    if (!rawName) {
      skipped++;
      return;
    }

    const rawSize = sizeCol ? (row[sizeCol] ?? '') : '';
    const sizeGuess = guessSize(rawSize) || guessSize(rawName);

    items.push({
      localId: nextLocalId(),
      name: rawName,
      description: descCol ? (row[descCol] ?? '').trim() : '',
      category: categoryCol ? (row[categoryCol] ?? '').trim() : '',
      size: sizeGuess,
      // Sem coluna de tecido: malha, o único tecido da loja.
      fabric: (fabricCol ? (row[fabricCol] ?? '').trim() : '') || FABRICS[0],
      colorName: colorCol ? (row[colorCol] ?? '').trim() : '',
      colorHex: '',
      priceInput: priceCol ? priceInputFromText(row[priceCol]) : '',
      weightInput: weightCol ? parseWeightBR(row[weightCol]) : '',
      pieceCountInput: (piecesCol ? (row[piecesCol] ?? '').trim() : '') || guessPieceCount(rawName),
      sourceRaw: JSON.stringify(row),
    });
  });

  return { items, skipped };
}

/** Converte qualquer imagem pra WebP no navegador, bem menor que JPEG/PNG
 *  na mesma qualidade visual, então toda imagem de rascunho entra já
 *  otimizada, sem depender de reprocessar no servidor. */
function compressToWebp(file: File, maxDim = 1600, quality = 0.82): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas indisponível'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        blob => {
          if (!blob) {
            reject(new Error('Falha ao gerar webp'));
            return;
          }
          resolve(blob);
        },
        'image/webp',
        quality,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não consegui abrir essa imagem'));
    };
    img.src = url;
  });
}

const inputSm =
  'w-full border border-mist bg-paper px-2 py-1.5 text-[15px] sm:text-[13px] focus:outline-none focus:ring-1 focus:ring-clay/20 rounded-[4px]';
const selectSm = inputSm;

export default function ImportarCsvPage() {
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
      throw new Error(
        typeof data?.error === 'string' ? data.error : (data?.error?.formErrors?.[0] ?? `Erro (status ${res.status})`),
      );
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
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
        const text = String(reader.result ?? '');
        const { items, skipped } = await parseGenericCsv(text);
        if (items.length === 0) {
          setCsvError('Nenhuma linha com nome/produto encontrada nesse CSV.');
          return;
        }
        setStaging(prev => [...prev, ...items]);
        if (skipped > 0) setCsvError(`${plural(skipped, 'linha ignorada', 'linhas ignoradas')} por não ter nome.`);
      } catch (err) {
        setCsvError(err instanceof Error ? err.message : 'Não foi possível ler esse CSV.');
      }
    };
    reader.onerror = () => setCsvError('Não foi possível ler esse arquivo.');
    reader.readAsText(file, 'utf-8');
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
      await authedFetch('/api/painel/catalog-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      setStaging([]);
      setCsvFileName('');
      await fetchDrafts();
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Não deu pra salvar como rascunho.');
    } finally {
      setSavingBatch(false);
    }
  }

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

  async function saveDraftField(draft: SavedDraft) {
    setBusy(draft.id, true);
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
      // Salvou com sucesso: descarta o buffer de digitação pra voltar a
      // exibir o valor formatado a partir do número já persistido.
      setPriceTextById(p => {
        const { [draft.id]: _omit, ...rest } = p;
        return rest;
      });
      setWeightTextById(p => {
        const { [draft.id]: _omit, ...rest } = p;
        return rest;
      });
    } catch (err) {
      setErr(draft.id, err instanceof Error ? err.message : 'Não salvou essa alteração.');
    } finally {
      setBusy(draft.id, false);
    }
  }

  async function deleteDraft(id: string) {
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

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-normal text-ink">Importar catálogo de um CSV</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-faint sm:text-[13px]">
            Suba qualquer CSV (nome/categoria, tamanho, cor, preço...), revise e edite as linhas, e salve como rascunho.
            Rascunhos ficam guardados aqui, não viram produto na loja até você adicionar as fotos e clicar em publicar.
          </p>
        </div>
        <Link
          href="/painel/produtos"
          className="inline-flex min-h-11 shrink-0 items-center text-[15px] font-semibold whitespace-nowrap text-mid hover:text-ink sm:text-[12px]"
        >
          Voltar
        </Link>
      </div>

      {/* ── Passo 1: upload + edição antes de salvar ── */}
      <section className="bg-paper border border-mist mb-6 rounded-xl p-5">
        <div className="mb-3 flex items-baseline gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-paper sm:text-[12px]">
            1
          </span>
          <h2 className="text-[15px] font-bold tracking-[0.02em] text-ink sm:text-[13px]">Suba o CSV</h2>
        </div>

        <p className="ml-[30px] max-w-lg text-[15px] text-ink sm:text-[13px]">
          Aceita qualquer cabeçalho comum (nome, categoria, tamanho, cor, preço, observação, tecido, peso) - não precisa
          ser um formato específico.
        </p>

        <div className="mt-4 ml-[30px] flex max-w-sm flex-col gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
            aria-label="Arquivo CSV"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="btn-primary min-h-12 self-start px-6 text-[15px] font-semibold"
          >
            Enviar CSV
          </button>
          {csvFileName && !csvError && (
            <p className="text-[13px] text-faint sm:text-[12px]">
              Arquivo: <strong>{csvFileName}</strong>
            </p>
          )}
          {csvError && (
            <div className="border flex items-start gap-2 rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-700 sm:text-[12px]">
              <IconAlert size={12} className="mt-0.5 shrink-0" /> {csvError}
            </div>
          )}
        </div>

        {staging.length > 0 && (
          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[15px] font-semibold text-ink sm:text-[12px]">
                {staging.length} linha{staging.length !== 1 ? 's' : ''} pra revisar antes de salvar
              </p>
              <button
                onClick={saveStagingAsDrafts}
                disabled={savingBatch}
                className="btn-primary min-h-12 px-5 text-[15px] font-semibold disabled:opacity-50"
              >
                {savingBatch ? 'Salvando...' : `Salvar ${staging.length} como rascunho`}
              </button>
            </div>
            <div className="border border-mist overflow-x-auto rounded-xl">
              <table className="w-full text-[15px] sm:text-[12px]">
                <thead>
                  <tr className="bg-warm text-left text-[13px] font-semibold text-mid sm:text-[12px]">
                    <th className="min-w-[180px] p-2">Nome</th>
                    <th className="min-w-[130px] p-2">Categoria</th>
                    <th className="min-w-[110px] p-2">Tamanho</th>
                    <th className="min-w-[130px] p-2">Tecido</th>
                    <th className="min-w-[120px] p-2">Cor</th>
                    <th className="min-w-[90px] p-2">Preço R$</th>
                    <th className="min-w-[80px] p-2">Peso (kg)</th>
                    <th className="min-w-[70px] p-2">Peças</th>
                    <th className="w-8 p-2" />
                  </tr>
                </thead>
                <tbody>
                  {staging.map((it, idx) => (
                    <tr key={it.localId} className="border-mist border-t align-top">
                      <td className="p-1.5">
                        <input
                          className={inputSm}
                          value={it.name}
                          onChange={e => updateStaging(idx, { name: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <Select
                          ariaLabel="Categoria"
                          triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                          value={it.category}
                          onChange={v => updateStaging(idx, { category: v })}
                          options={[
                            { value: '', label: 'Selecione' },
                            ...CATEGORIES.map(c => ({ value: c, label: c })),
                          ]}
                        />
                      </td>
                      <td className="p-1.5">
                        {isSizelessCategory(it.category) ? (
                          <span className="text-[13px] text-faint italic sm:text-[12px]">Único (fronha)</span>
                        ) : (
                          <Select
                            ariaLabel="Tamanho"
                            triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                            value={it.size}
                            onChange={v => updateStaging(idx, { size: v })}
                            options={[
                              { value: '', label: 'Selecione' },
                              ...SIZES.filter(s => s !== 'unico').map(s => ({ value: s, label: SIZE_LABEL[s] })),
                            ]}
                          />
                        )}
                      </td>
                      <td className="p-1.5">
                        <Select
                          ariaLabel="Tecido"
                          triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                          value={it.fabric}
                          onChange={v => updateStaging(idx, { fabric: v })}
                          options={[{ value: '', label: 'Selecione' }, ...FABRICS.map(f => ({ value: f, label: f }))]}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={inputSm}
                          value={it.colorName}
                          onChange={e => updateStaging(idx, { colorName: e.target.value })}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={inputSm}
                          inputMode="decimal"
                          value={it.priceInput}
                          onChange={e => updateStaging(idx, { priceInput: e.target.value })}
                          placeholder="0,00"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={inputSm}
                          inputMode="decimal"
                          value={it.weightInput}
                          onChange={e => updateStaging(idx, { weightInput: e.target.value })}
                          placeholder="0,800"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          className={inputSm}
                          inputMode="numeric"
                          value={it.pieceCountInput}
                          onChange={e => updateStaging(idx, { pieceCountInput: e.target.value })}
                          placeholder="3"
                        />
                      </td>
                      <td className="p-1.5 text-center">
                        <button
                          onClick={() => removeStaging(idx)}
                          aria-label="Remover linha"
                          className="text-faint hover:text-red-600"
                        >
                          <IconX size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* ── Passo 2: rascunhos salvos, editar, adicionar imagens, publicar ── */}
      <section className="mb-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-baseline gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-paper sm:text-[12px]">
              2
            </span>
            <h2 className="text-[15px] font-bold tracking-[0.02em] text-ink sm:text-[13px]">
              Rascunhos salvos{' '}
              {pendingDrafts.length > 0 && `(${pendingDrafts.length} pendente${pendingDrafts.length !== 1 ? 's' : ''})`}
            </h2>
          </div>
          {pendingDrafts.length > 0 && (
            <button
              onClick={deleteAllDrafts}
              disabled={deletingAll}
              className="flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-faint hover:text-red-600 disabled:opacity-50 sm:text-[12px]"
            >
              <IconTrash size={15} /> {deletingAll ? 'Apagando...' : 'Apagar todos os rascunhos'}
            </button>
          )}
        </div>

        {loadingDrafts && (
          <div className="ml-[30px]">
            <div className="flex flex-col gap-2" aria-busy="true" aria-label="Carregando">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="skeleton h-10 !rounded-lg" />
              ))}
            </div>
          </div>
        )}
        {draftsError && (
          <div className="border ml-[30px] flex max-w-lg items-start gap-2 rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-700 sm:text-[12px]">
            <IconAlert size={12} className="mt-0.5 shrink-0" /> {draftsError}
          </div>
        )}
        {!loadingDrafts && pendingDrafts.length === 0 && (
          <p className="ml-[30px] text-[15px] text-faint sm:text-[13px]">
            Nenhum rascunho pendente. Suba um CSV acima pra começar.
          </p>
        )}

        <div className="mt-3 flex flex-col gap-3">
          {pendingDrafts.map(d => {
            const busy = !!rowBusy[d.id];
            const err = rowError[d.id];
            return (
              <div key={d.id} className="border border-mist bg-paper rounded-xl p-4">
                <div className="flex gap-4">
                  <div
                    className={
                      'border flex shrink-0 flex-wrap gap-2 rounded-sm p-2 transition-colors ' +
                      (dragOverId === d.id ? 'border-ink bg-warm' : 'border-transparent')
                    }
                    style={{ maxWidth: 240 }}
                    onDragOver={e => {
                      e.preventDefault();
                      if (!busy) setDragOverId(d.id);
                    }}
                    onDragLeave={e => {
                      // Só limpa o destaque quando o cursor realmente sai do
                      // container (não a cada filho sobrevoado, senão pisca).
                      if (e.currentTarget === e.target) setDragOverId(null);
                    }}
                    onDrop={e => {
                      e.preventDefault();
                      setDragOverId(null);
                      if (busy) return;
                      const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
                      if (files.length === 0) return;
                      const dt = new DataTransfer();
                      files.forEach(f => dt.items.add(f));
                      handleAddImages(d, dt.files);
                    }}
                  >
                    {d.images.map((img, i) => (
                      <div
                        key={img.path}
                        className="border border-mist bg-white group relative h-20 w-20 overflow-hidden rounded-xl"
                      >
                        <Thumb src={img.url} sizes="80px" />
                        <button
                          onClick={() => removeImage(d, i)}
                          disabled={busy}
                          className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-[13px] leading-none text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black/80 sm:text-[12px]"
                          aria-label="Remover imagem"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <label
                      className={
                        'border flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-sm border-dashed px-1 text-center text-[13px] text-faint transition-colors sm:text-[12px] ' +
                        (busy ? 'cursor-wait opacity-50' : 'cursor-pointer hover:border-ink hover:bg-warm') +
                        (dragOverId === d.id ? ' border-ink' : ' border-mist')
                      }
                    >
                      {busy ? (
                        <span
                          className="border-mist h-4 w-4 animate-spin rounded-full border-2 border-t-ink"
                          aria-hidden
                        />
                      ) : (
                        <IconCamera size={16} className="shrink-0" />
                      )}
                      <span>{busy ? 'enviando…' : 'arraste ou clique'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        disabled={busy}
                        onChange={e => {
                          handleAddImages(d, e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="col-span-2 sm:col-span-4">
                      <label className="label">Nome</label>
                      <input
                        className={inputSm}
                        value={d.name}
                        onChange={e => updateDraftLocal(d.id, { name: e.target.value })}
                        onBlur={() => saveDraftField(d)}
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-4">
                      <label className="label">Descrição</label>
                      <textarea
                        className={inputSm}
                        rows={2}
                        value={d.description}
                        onChange={e => updateDraftLocal(d.id, { description: e.target.value })}
                        onBlur={() => saveDraftField(d)}
                      />
                    </div>
                    <div>
                      <label className="label">Preço (R$)</label>
                      <input
                        className={inputSm}
                        inputMode="decimal"
                        value={
                          priceTextById[d.id] ?? (d.priceBRL != null ? d.priceBRL.toFixed(2).replace('.', ',') : '')
                        }
                        onChange={e => {
                          const raw = e.target.value;
                          setPriceTextById(p => ({ ...p, [d.id]: raw }));
                          const v = parseBRL(raw);
                          updateDraftLocal(d.id, { priceBRL: Number.isFinite(v) ? v : null });
                        }}
                        onBlur={() => {
                          setPriceTextById(p => {
                            const { [d.id]: _omit, ...rest } = p;
                            return rest;
                          });
                          saveDraftField(d);
                        }}
                        placeholder="0,00"
                      />
                    </div>
                    <div>
                      <label className="label">Peso (kg)</label>
                      <input
                        className={inputSm}
                        inputMode="decimal"
                        value={weightTextById[d.id] ?? (d.weightKg != null ? String(d.weightKg).replace('.', ',') : '')}
                        onChange={e => {
                          const raw = e.target.value;
                          setWeightTextById(p => ({ ...p, [d.id]: raw }));
                          const v = parseFloat(raw.replace(',', '.'));
                          updateDraftLocal(d.id, { weightKg: Number.isFinite(v) ? v : null });
                        }}
                        onBlur={() => {
                          setWeightTextById(p => {
                            const { [d.id]: _omit, ...rest } = p;
                            return rest;
                          });
                          saveDraftField(d);
                        }}
                        placeholder="0,275"
                      />
                    </div>
                    <div>
                      <label className="label">Peças</label>
                      <input
                        className={inputSm}
                        inputMode="numeric"
                        value={d.pieceCount != null ? String(d.pieceCount) : ''}
                        onChange={e => {
                          const v = parseInt(e.target.value, 10);
                          updateDraftLocal(d.id, { pieceCount: Number.isFinite(v) ? v : null });
                        }}
                        onBlur={() => saveDraftField(d)}
                        placeholder="3"
                      />
                    </div>
                    <div>
                      <label className="label">Categoria</label>
                      <Select
                        ariaLabel="Categoria"
                        triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                        value={d.category}
                        onChange={v => {
                          updateDraftLocal(d.id, { category: v });
                          saveDraftField({ ...d, category: v });
                        }}
                        options={[{ value: '', label: 'Selecione' }, ...CATEGORIES.map(c => ({ value: c, label: c }))]}
                      />
                    </div>
                    <div>
                      <label className="label">Tamanho</label>
                      {isSizelessCategory(d.category) ? (
                        <p className={`${inputSm} bg-warm text-faint italic`}>Único (fronha não tem tamanho)</p>
                      ) : (
                        <Select
                          ariaLabel="Tamanho"
                          triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                          value={d.size}
                          onChange={v => {
                            updateDraftLocal(d.id, { size: v });
                            saveDraftField({ ...d, size: v });
                          }}
                          options={[
                            { value: '', label: 'Selecione' },
                            ...SIZES.filter(s => s !== 'unico').map(s => ({ value: s, label: SIZE_LABEL[s] })),
                          ]}
                        />
                      )}
                    </div>
                    <div>
                      <label className="label">Tecido</label>
                      <Select
                        ariaLabel="Tecido"
                        triggerClassName={selectSm + ' flex items-center justify-between gap-2 cursor-pointer'}
                        value={d.fabric}
                        onChange={v => {
                          updateDraftLocal(d.id, { fabric: v });
                          saveDraftField({ ...d, fabric: v });
                        }}
                        options={[{ value: '', label: 'Selecione' }, ...FABRICS.map(f => ({ value: f, label: f }))]}
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="label">
                        Cor <span className="font-normal text-faint">(opcional)</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          className={inputSm}
                          value={d.colorHex}
                          onChange={e => updateDraftLocal(d.id, { colorHex: e.target.value })}
                          onBlur={() => saveDraftField(d)}
                          placeholder="#1a1a2e"
                        />
                        <input
                          className={inputSm}
                          value={d.colorName}
                          onChange={e => updateDraftLocal(d.id, { colorName: e.target.value })}
                          onBlur={() => saveDraftField(d)}
                          placeholder="Azul marinho"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {err && <p className="mt-2 text-[15px] text-red-600 sm:text-[12px]">{err}</p>}

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <button
                    onClick={() => publishDraft(d.id)}
                    disabled={busy}
                    className="btn-primary min-h-12 px-5 text-[15px] font-semibold disabled:opacity-50"
                  >
                    {busy ? 'Aguarde...' : 'Publicar'}
                  </button>
                  <button
                    onClick={() => deleteDraft(d.id)}
                    disabled={busy}
                    className="flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-faint hover:text-red-600 sm:text-[12px]"
                  >
                    <IconTrash size={15} /> Apagar rascunho
                  </button>
                  {d.sourceRaw && (
                    <details className="text-[15px] text-faint sm:text-[12px]">
                      <summary className="cursor-pointer py-2.5 select-none">Ver linha original do CSV</summary>
                      <pre className="border border-mist mt-1 rounded-xl bg-warm p-2 text-[13px] break-all whitespace-pre-wrap sm:text-[12px]">
                        {d.sourceRaw}
                      </pre>
                    </details>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Já publicados a partir de rascunho (histórico rápido) ── */}
      {publishedDrafts.length > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-bold tracking-[0.02em] text-ink sm:text-[13px]">Publicados recentemente</h2>
          </div>
          <div className="flex flex-col gap-2">
            {publishedDrafts.map(d => (
              <div
                key={d.id}
                className="border border-mist flex items-center justify-between rounded-xl bg-warm/40 p-3 text-[15px] sm:text-[12px]"
              >
                <span className="flex items-center gap-2 text-ink">
                  <IconCheck size={12} className="text-green-600" /> {d.name}
                </span>
                {d.publishedProductId && (
                  <Link href="/painel/produtos" className="font-semibold text-clay hover:text-clay-d">
                    Ver na lista de produtos
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
