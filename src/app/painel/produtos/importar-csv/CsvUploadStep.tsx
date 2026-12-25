import { IconAlert, IconX } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { CATEGORIES, SIZES, SIZE_LABEL, FABRICS } from '@/lib/catalog/productOptions';

import type { CsvImportModel } from './csvImportModel';
import { isSizelessCategory } from './csvParse';
import { inputSm } from './fieldClasses';

const selectSm = inputSm;

// Passo 1: subir o CSV e conferir os itens antes de salvar.
export function CsvUploadStep({ f }: { f: CsvImportModel }) {
  const {
    csvError,
    csvFileName,
    fileInputRef,
    staging,
    savingBatch,
    handleCsvUpload,
    updateStaging,
    removeStaging,
    saveStagingAsDrafts,
  } = f;
  return (
    <>
      {/* ── Passo 1: upload + edição antes de salvar ── */}
      <section className="bg-paper border border-mist mb-6 rounded-xl p-5">
        <div className="mb-3 flex items-baseline gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-paper sm:text-[12px]">
            1
          </span>
          <h2 className="text-[15px] font-bold tracking-[0.02em] text-ink sm:text-[13px]">Escolha a planilha</h2>
        </div>

        <p className="ml-[30px] max-w-lg text-[15px] text-ink sm:text-[13px]">
          Salve a planilha como CSV (no Excel ou no Google Planilhas: Arquivo, Salvar como, CSV). As colunas podem ter
          qualquer nome comum, como nome, categoria, tamanho, cor, preço, tecido e peso.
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
            Escolher planilha
          </button>
          {csvFileName && !csvError && (
            <p className="text-[13px] text-faint sm:text-[12px]">
              Arquivo: <strong>{csvFileName}</strong>
            </p>
          )}
          {csvError && (
            <div className="border flex items-start gap-2 rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-700 sm:text-[12px]">
              <IconAlert size={15} className="mt-0.5 shrink-0" /> {csvError}
            </div>
          )}
        </div>

        {staging.length > 0 && (
          <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[15px] font-semibold text-ink sm:text-[12px]">
                {staging.length === 1 ? '1 produto para conferir' : `${staging.length} produtos para conferir`} antes de
                salvar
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
                          aria-label={`Tirar ${it.name || 'esta linha'} da lista`}
                          className="inline-flex size-11 items-center justify-center rounded-lg text-faint transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <IconX size={16} />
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
    </>
  );
}
