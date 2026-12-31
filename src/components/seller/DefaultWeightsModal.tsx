'use client';

/**
 * Popup "Pesos padrão por tamanho".
 *
 * Guarda em settings/store.defaultWeightsBySize um peso (kg) sugerido pra
 * cada tamanho (solteiro/casal/queen/king/berco/unico). O ProductForm usa
 * isso pra auto-preencher o campo "Peso por unidade" assim que o admin
 * escolhe o tamanho da 1ª variação, eliminando a digitação repetida do
 * mesmo valor toda vez que cadastra um produto do mesmo tamanho.
 *
 * Sempre grava o objeto inteiro (todos os tamanhos), nunca um merge parcial
 * de chave única — getSettings()/leitura no client fazem
 * `{ ...STORE_DEFAULTS, ...docData }`, um objeto parcial aqui sobrescreveria
 * os tamanhos não alterados.
 */

import { doc, setDoc } from 'firebase/firestore';
import { useState } from 'react';

import { Overlay } from '@/components/ui/Overlay';
import { SIZES, SIZE_LABEL } from '@/lib/catalog/productOptions';
import { db } from '@/lib/firebase/db';
import { QUEUED_TEXT, savedOrQueued } from '@/lib/platform/queuedWrite';
import { STORE_DEFAULTS, type StoreSettings } from '@/lib/settings/storeSettings';

// "Único" é o tamanho da fronha avulsa: aqui o nome que a equipe reconhece.
const weightLabel = (s: string) => (s === 'unico' ? 'Fronha' : SIZE_LABEL[s]);

interface Props {
  current: StoreSettings['defaultWeightsBySize'];
  onClose: () => void;
  onSaved: (next: StoreSettings['defaultWeightsBySize']) => void;
}

export function DefaultWeightsModal({ current, onClose, onSaved }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const s of SIZES) {
      const v = current[s] ?? STORE_DEFAULTS.defaultWeightsBySize[s] ?? 0.8;
      out[s] = String(v);
    }
    return out;
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function setValue(size: string, v: string) {
    setValues(prev => ({ ...prev, [size]: v }));
  }

  async function handleSave(close: () => void) {
    if (saving) return; // botão com aria-disabled enquanto salva
    const next: Record<string, number> = {};
    for (const s of SIZES) {
      const n = parseFloat((values[s] ?? '').replace(',', '.'));
      if (!n || n <= 0) {
        setError(`Informe um peso válido para "${weightLabel(s)}".`);
        return;
      }
      next[s] = n;
    }
    setSaving(true);
    setError('');
    try {
      // Só esta chave (merge): regravar o documento inteiro, com a cópia velha
      // do aparelho, desfazia o que foi mudado em outro.
      const how = await savedOrQueued(
        setDoc(doc(db, 'settings', 'store'), { defaultWeightsBySize: next }, { merge: true }),
      );
      onSaved(next as StoreSettings['defaultWeightsBySize']);
      if (how === 'queued') {
        setError(QUEUED_TEXT);
        return;
      }
      close();
    } catch (e) {
      console.error(e);
      setError('Erro ao salvar. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Overlay
      onClose={onClose}
      labelledBy="weights-title"
      className="bg-paper flex max-h-[85dvh] w-full max-w-sm flex-col gap-4 overflow-y-auto overscroll-contain rounded-2xl p-5 shadow-xl"
    >
      {close => (
        <>
          <div>
            <h2 id="weights-title" className="text-[17px] font-bold text-ink sm:text-[14px]">
              Pesos padrão por tamanho
            </h2>
            <p className="mt-1 text-[15px] text-faint sm:text-[12px]">
              Usado pra sugerir o peso automaticamente ao cadastrar um produto novo. Você sempre pode ajustar o peso de
              um produto específico depois.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
            >
              {error}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            {SIZES.map(s => (
              <div key={s} className="flex items-center justify-between gap-3">
                <label htmlFor={`weight-${s}`} className="text-[15px] font-medium text-mid sm:text-[13px]">
                  {weightLabel(s)}
                </label>
                <div className="relative w-28">
                  <input
                    id={`weight-${s}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    value={values[s] ?? ''}
                    onChange={e => setValue(s, e.target.value)}
                    className="input-sm w-full pr-9 text-right text-[15px] sm:text-sm"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-sm text-faint sm:text-[11px]">
                    kg
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleSave(close)}
              aria-disabled={saving || undefined}
              className="btn-primary flex-1 py-2.5 text-[15px] sm:text-[13px]"
            >
              {saving ? (
                <>
                  <span className="spinner" />
                  Salvando…
                </>
              ) : (
                'Salvar padrões'
              )}
            </button>
            <button
              type="button"
              onClick={close}
              className="border border-mist rounded-xl px-4 py-2.5 text-[15px] font-medium text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.98] sm:text-[13px]"
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </Overlay>
  );
}
