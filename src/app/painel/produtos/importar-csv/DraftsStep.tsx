import { IconAlert, IconCamera, IconTrash } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { Thumb } from '@/components/ui/Thumb';
import { CATEGORIES, SIZES, SIZE_LABEL, FABRICS } from '@/lib/catalog/productOptions';
import { parseBRL } from '@/lib/shared/parseBRL';

import type { CsvImportModel } from './csvImportModel';
import { isSizelessCategory } from './csvParse';
import { inputSm } from './fieldClasses';

const selectSm = inputSm;

// Passo 2: rascunhos salvos, editar, adicionar imagens e publicar.
export function DraftsStep({ f }: { f: CsvImportModel }) {
  const {
    loadingDrafts,
    draftsError,
    rowBusy,
    rowError,
    deletingAll,
    priceTextById,
    setPriceTextById,
    weightTextById,
    setWeightTextById,
    dragOverId,
    setDragOverId,
    updateDraftLocal,
    saveDraftField,
    deleteDraft,
    deleteAllDrafts,
    publishDraft,
    handleAddImages,
    removeImage,
    pendingDrafts,
  } = f;
  return (
    <>
      {/* ── Passo 2: rascunhos salvos, editar, adicionar imagens, publicar ── */}
      <section className="mb-10">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-baseline gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-bold text-paper sm:text-[12px]">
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
              className="flex min-h-12 items-center gap-1.5 text-[15px] font-semibold text-faint hover:text-red-600 disabled:opacity-50 sm:text-[12px]"
            >
              <IconTrash size={15} /> {deletingAll ? 'Apagando...' : 'Apagar todos os rascunhos'}
            </button>
          )}
        </div>

        {loadingDrafts && (
          <div className="ml-[30px]">
            <div className="flex flex-col gap-2" aria-busy="true">
              <span className="sr-only">Carregando</span>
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
            Nenhum rascunho por enquanto. Escolha uma planilha no passo 1 para começar.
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
                          className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-[16px] leading-none text-white transition-opacity group-hover:opacity-100 hover:bg-black/80 focus-visible:opacity-100 sm:h-6 sm:w-6 sm:text-[13px] [@media(hover:hover)]:opacity-0"
                          aria-label="Remover imagem"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                    <label
                      className={
                        'border flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-sm border-dashed px-1 text-center text-sm text-faint transition-colors sm:text-[12px] ' +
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
                    className="flex min-h-12 items-center gap-1.5 text-[15px] font-semibold text-faint hover:text-red-600 sm:text-[12px]"
                  >
                    <IconTrash size={15} /> Apagar rascunho
                  </button>
                  {d.sourceRaw && (
                    <details className="text-[15px] text-faint sm:text-[12px]">
                      <summary className="cursor-pointer py-2.5 select-none">Ver a linha como veio da planilha</summary>
                      <pre className="border border-mist mt-1 rounded-xl bg-warm p-2 text-sm break-all whitespace-pre-wrap sm:text-[12px]">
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
    </>
  );
}
