import { collection, query, where, getDocs } from 'firebase/firestore';
import { useState, useEffect } from 'react';

import type { CATEGORIES } from '@/lib/catalog/productOptions';
import { suggestProductName } from '@/lib/catalog/productOptions';
import { db } from '@/lib/firebase/db';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';

import type { ProductBasics } from './productBasics';
import type { FieldKey } from './shared';

// Estado do formulário: salvando, erro, etapa, estoque atual e nome sugerido.
export function useFormStatus({
  initial,
  isEdit,
  touched,
  setName,
  nameEditedManually,
  category,
  size,
  fronhaCount,
}: ProductBasics) {
  const [showCamera, setShowCamera] = useState(false);
  const [saving, setSaving] = useState(false);
  const { leave: leaveEdit } = useUnsavedGuard(isEdit && touched && !saving, {
    detail: 'As alterações deste produto ainda não foram salvas.',
    backHref: '/painel/produtos',
  });
  const [error, setError] = useState('');
  // Produto novo é um passo a passo (uma etapa por tela, no celular é o que
  // menos confunde); a edição continua numa página só.
  const WIZARD_STEPS = ['Fotos', 'O que é', 'Nome e preço', 'Conferir'] as const;
  const [wizardStep, setWizardStep] = useState(1);
  const [created, setCreated] = useState<{ id: string; name: string; active: boolean } | null>(null);
  // Erro de preenchimento mostrado JUNTO do campo (e na barra de salvar):
  // antes só aparecia no topo da página, fora da tela, e parecia que o
  // botão não fazia nada.
  const [fieldError, setFieldError] = useState<{ field: FieldKey; msg: string } | null>(null);

  const [existingSkus, setExistingSkus] = useState<
    Record<string, { quantity: number; reserved: number; color?: string; colorName?: string }>
  >({});
  useEffect(() => {
    if (!isEdit || !initial?.id) return;
    const productId = initial.id;
    getDocs(query(collection(db, 'inventory'), where('productId', '==', productId)))
      .then(snap => {
        const map: Record<string, { quantity: number; reserved: number; color?: string; colorName?: string }> = {};
        snap.forEach(d => {
          const data = d.data();
          map[d.id] = {
            quantity: data.quantity ?? 0,
            reserved: data.reserved ?? 0,
            color: data.variant?.color,
            colorName: data.variant?.colorName,
          };
        });
        setExistingSkus(map);
      })
      .catch(() => {});
  }, [isEdit, initial?.id]);

  const currentNameSuggestion = suggestProductName({
    category: category as (typeof CATEGORIES)[number],
    size,
    fronhaCount: category === 'Jogos de cama' ? fronhaCount : undefined,
  });

  // Nome sugerido entra com destaque de 900 ms (mesmo padrão do peso).
  // Ajuste durante o render (sem effect): quando a sugestão muda, ou o nome
  // volta a ser automático, aplica na hora; o effect só apaga o destaque.
  const [justAutoUpdated, setJustAutoUpdated] = useState(false);
  const autoName = nameEditedManually ? null : currentNameSuggestion;
  const [appliedName, setAppliedName] = useState<{ value: string | null } | null>(null);
  if (!appliedName || appliedName.value !== autoName) {
    setAppliedName({ value: autoName });
    if (autoName !== null) {
      setName(autoName);
      setJustAutoUpdated(true);
    }
  }
  useEffect(() => {
    if (!justAutoUpdated) return;
    const t = setTimeout(() => setJustAutoUpdated(false), 900);
    return () => clearTimeout(t);
  }, [justAutoUpdated, appliedName]);

  /* ───────────────────────── Rascunho automático ───────────────────────── */
  // Só pra criação de produto novo (edição sempre parte do doc real, não
  // faz sentido "recuperar rascunho" ali). Salva com debounce no
  // localStorage, oferece recuperar ao abrir a tela em branco, e apaga ao
  // salvar com sucesso ou ao descartar explicitamente.
  return {
    leaveEdit,
    showCamera,
    setShowCamera,
    saving,
    setSaving,
    error,
    setError,
    WIZARD_STEPS,
    wizardStep,
    setWizardStep,
    created,
    setCreated,
    fieldError,
    setFieldError,
    existingSkus,
    setExistingSkus,
    currentNameSuggestion,
    justAutoUpdated,
    setJustAutoUpdated,
  };
}

export type FormStatus = ReturnType<typeof useFormStatus>;
