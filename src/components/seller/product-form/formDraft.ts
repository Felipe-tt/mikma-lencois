import { useState, useEffect, useRef } from 'react';

import type { CATEGORIES } from '@/lib/catalog/productOptions';

import { forgetDraftId } from './draftProductId';
import type { FormStatus } from './formStatus';
import type { ProductBasics } from './productBasics';
import type { ProductSpecs } from './productSpecs';
import type { ProductVariants } from './productVariants';
import type { ProductWeight } from './productWeight';
import { DRAFT_KEY, dataUrlToBlob, type ImgEntry, type DraftShape } from './shared';

// Rascunho do produto novo no aparelho: recuperar, descartar e salvar sozinho.
export function useFormDraft({
  isEdit,
  name,
  setName,
  nameEditedManually,
  setNameEditedManually,
  description,
  setDescription,
  price,
  setPrice,
  category,
  setCategory,
  tags,
  setTags,
  active,
  setActive,
  size,
  setSize,
  fronhaCount,
  setFronhaCount,
  yarnCount,
  setYarnCount,
  composition,
  setComposition,
  weightGsm,
  setWeightGsm,
  certifications,
  setCertifications,
  specsOpen,
  setSpecsOpen,
  weightKg,
  setWeightKg,
  weightEditedManually,
  setWeightEditedManually,
  weightTypedByHand,
  setWeightTypedByHand,
  images,
  setImages,
  rows,
  setRows,
  created,
  wizardStep,
  setWizardStep,
  WIZARD_STEPS,
}: ProductBasics & ProductSpecs & ProductWeight & ProductVariants & FormStatus) {
  const [draftBannerDismissed, setDraftBannerDismissed] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<DraftShape | null>(null);
  const [photosNotKept, setPhotosNotKept] = useState(false);
  const draftRestoredRef = useRef(false);
  const autoRestoreRef = useRef(false);
  // Este cadastro já gravou rascunho próprio: ao reabrir a tela (o Next a
  // guarda escondida e refaz os efeitos), o rascunho guardado é ele mesmo, e
  // oferecer "continuar" depois de publicar criava um produto repetido.
  const ownDraftRef = useRef(false);
  useEffect(() => {
    if (pendingDraft && autoRestoreRef.current) {
      autoRestoreRef.current = false;
      void restoreDraft();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft]);

  useEffect(() => {
    if (isEdit || ownDraftRef.current) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      // localStorage só existe no navegador; lido uma vez ao abrir.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage só existe depois de montar
      if (raw) setPendingDraft(JSON.parse(raw));
    } catch {
      /* localStorage indisponível ou JSON corrompido, ignora */
    }
    if (new URLSearchParams(window.location.search).has('continuar')) autoRestoreRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function restoreDraft() {
    if (!pendingDraft) return;
    const d = pendingDraft;
    setName(d.name);
    setNameEditedManually(d.nameEditedManually);
    setDescription(d.description);
    setPrice(d.price);
    setCategory(d.category as (typeof CATEGORIES)[number]);
    setSize(d.size);
    setFronhaCount(d.fronhaCount);
    setTags(d.tags);
    setActive(d.active);
    setYarnCount(d.yarnCount);
    setComposition(d.composition);
    setWeightGsm(d.weightGsm);
    setCertifications(d.certifications);
    setSpecsOpen(d.specsOpen);
    setWeightKg(d.weightKg);
    setWeightEditedManually(d.weightEditedManually);
    setWeightTypedByHand(d.weightTypedByHand);
    setRows(d.rows);
    // dataURL -> Blob de novo, pra poder subir pro Storage no submit
    // Decodifica na mão: fetch(data:...) é bloqueado pela CSP (connect-src)
    // e as fotos do rascunho sumiam ao recuperar.
    const restoredImages = d.images.map(dataUrl => {
      try {
        return { dataUrl, blob: dataUrlToBlob(dataUrl) } as ImgEntry;
      } catch {
        return null;
      }
    });
    const restoredOk = restoredImages.filter((i): i is ImgEntry => !!i);
    setImages(restoredOk);
    // Volta para o passo em que parou (antes recomeçava sempre nas fotos).
    // Sem foto, fica no primeiro: é o que falta.
    if (d.step && restoredOk.length > 0) setWizardStep(Math.min(Math.max(1, d.step), WIZARD_STEPS.length));
    draftRestoredRef.current = true;
    setPendingDraft(null);
    setDraftBannerDismissed(true);
  }

  function discardDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
      forgetDraftId();
    } catch {
      /* ignora */
    }
    setPendingDraft(null);
    setDraftBannerDismissed(true);
  }

  // Autosave com debounce — não salva enquanto o banner de "recuperar
  // rascunho anterior" ainda não foi resolvido (evita sobrescrever o
  // rascunho antigo antes da pessoa decidir usá-lo ou não).
  useEffect(() => {
    if (isEdit || (pendingDraft && !draftRestoredRef.current)) return;
    // Só conta o que a pessoa fez: o nome sugerido e a linha de cor que já
    // vêm prontos não são "cadastro pela metade".
    const hasContent = (nameEditedManually && name) || description || price || images.length > 0;
    if (!hasContent || created) return;
    const t = setTimeout(() => {
      const draft: DraftShape = {
        name,
        nameEditedManually,
        description,
        price,
        category,
        size,
        fronhaCount,
        tags,
        active,
        yarnCount,
        composition,
        weightGsm,
        certifications,
        specsOpen,
        weightKg,
        weightEditedManually,
        weightTypedByHand,
        images: images.map(i => i.dataUrl),
        rows,
        savedAt: Date.now(),
        step: wizardStep,
      };
      ownDraftRef.current = true;
      // Muitas fotos não cabem no aparelho: guarda só a capa, ou nenhuma, para
      // não perder também o nome, o preço e as cores.
      for (const count of new Set([images.length, Math.min(images.length, 1), 0])) {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...draft, images: draft.images.slice(0, count) }));
          setPhotosNotKept(count < images.length);
          break;
        } catch {
          /* cheio: tenta com menos fotos */
        }
      }
    }, 600);
    return () => clearTimeout(t);
  }, [
    isEdit,
    pendingDraft,
    name,
    nameEditedManually,
    description,
    price,
    category,
    size,
    fronhaCount,
    tags,
    active,
    yarnCount,
    composition,
    weightGsm,
    certifications,
    specsOpen,
    weightKg,
    weightEditedManually,
    weightTypedByHand,
    images,
    rows,
    created,
    wizardStep,
  ]);

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY);
      forgetDraftId();
    } catch {
      /* ignora */
    }
    setPendingDraft(null);
  }

  /* ─────────────────────── Duplicar produto existente ──────────────────── */
  return {
    photosNotKept,
    draftBannerDismissed,
    setDraftBannerDismissed,
    pendingDraft,
    setPendingDraft,
    draftRestoredRef,
    autoRestoreRef,
    restoreDraft,
    discardDraft,
    clearDraft,
  };
}

export type FormDraft = ReturnType<typeof useFormDraft>;
