import { useState, useRef } from 'react';

import { sampleDominantColor } from '@/lib/catalog/colorNames';
import { CATEGORIES, FABRICS, type Size } from '@/lib/catalog/productOptions';
import { removedVariants } from '@/lib/catalog/removedVariants';
import { vibrate } from '@/lib/shared/haptics';
import { parseBRL, centsToInput } from '@/lib/shared/parseBRL';
import type { Product } from '@/types';

import type { ColorCheckState } from './colorCheck';
import type { FormStatus } from './formStatus';
import type { ProductBasics } from './productBasics';
import type { ProductSpecs } from './productSpecs';
import type { ProductVariants } from './productVariants';
import type { ProductWeight } from './productWeight';
import { smoothScroll, colorFieldKey, parseDecimal, type FabricRow, type FieldKey } from './shared';

// Duplicar produto, fotos, aviso junto do campo e etapas do passo a passo.
export function useFormNavigation({
  initial,
  fid,
  isEdit,
  setTouched,
  name,
  setName,
  setNameEditedManually,
  setDescription,
  price,
  setPrice,
  setCategory,
  setTags,
  size,
  setSize,
  setFronhaCount,
  setYarnCount,
  setComposition,
  setWeightGsm,
  setCertifications,
  setSpecsOpen,
  weightKg,
  setWeightKg,
  setWeightEditedManually,
  images,
  setImages,
  setRemovedUrls,
  rows,
  setRows,
  variantIdFor,
  rowMemoryRef,
  colorUnchosen,
  colorPending,
  colorPendingMsg,
  setError,
  WIZARD_STEPS,
  wizardStep,
  setWizardStep,
  fieldError,
  setFieldError,
  existingSkus,
}: ProductBasics & ProductSpecs & ProductWeight & ProductVariants & ColorCheckState & FormStatus) {
  const [duplicateModalOpen, setDuplicateModalOpen] = useState(false);
  function applyDuplicateSource(p: Product) {
    setName(p.name + ' (cópia)');
    setNameEditedManually(true);
    setDescription(p.description ?? '');
    setPrice(p.price ? centsToInput(p.storePrice ?? p.price) : '');
    setCategory((p.category as (typeof CATEGORIES)[number]) ?? CATEGORIES[0]);
    if (p.variants?.[0]?.size) setSize(p.variants[0].size as Size);
    if (p.fronhaCount) setFronhaCount(p.fronhaCount);
    setTags(p.tags?.join(', ') ?? '');
    setYarnCount(p.yarnCount ?? '');
    setComposition(p.composition ?? '');
    setWeightGsm(p.weightGsm ? String(p.weightGsm) : '');
    setCertifications(p.certifications?.join(', ') ?? '');
    setSpecsOpen(!!(p.yarnCount || p.composition || p.weightGsm || p.certifications?.length));
    if (p.weightKg) {
      setWeightKg(String(p.weightKg));
      setWeightEditedManually(true);
    }
    // Copia os tecidos (linhas), mas NUNCA fotos/cor/estoque — cada produto
    // novo tem lote e fotos próprios, mesmo partindo de um "parecido".
    const newRows: FabricRow[] = (p.variants ?? []).map(v => ({
      fabric: v.fabric ?? FABRICS[0],
      color: '#E8DCC8',
      colorName: '',
      qty: 1,
    }));
    setRows(newRows);
    rowMemoryRef.current = new Map(newRows.map(r => [r.fabric, r]));
    setDuplicateModalOpen(false);
  }

  const priceInputRef = useRef<HTMLInputElement>(null);
  function handlePhotosCaptured(photos: Array<{ dataUrl: string; blob: Blob }>) {
    // A câmera abre fora do formulário: sem isto, sair perdia a foto nova calado.
    setTouched(true);
    const isFirstPhoto = images.length === 0;
    setImages(prev => [...prev, ...photos]);
    if (isFirstPhoto) {
      // Tecidos pré-carregados do cadastro anterior (via staffPrefs) já
      // viram linha antes de existir qualquer foto, então a detecção
      // automática de cor (que só dispara ao marcar um tecido novo) nunca
      // rodou pra eles. Agora que a primeira foto chegou, tenta de novo
      // pra qualquer linha que ainda esteja na cor placeholder — sem isso,
      // o cadastro mais comum (categoria/tamanho/tecidos repetidos) nunca
      // se beneficiaria da cor automática.
      const cover = photos[0]?.dataUrl;
      if (cover) {
        const stillPlaceholder = new Set(rows.filter(r => r.color === '#E8DCC8').map(r => r.fabric));
        if (stillPlaceholder.size > 0) {
          sampleDominantColor(cover)
            .then(hex => {
              if (!hex) return;
              setRows(cur => cur.map(r => (stillPlaceholder.has(r.fabric) ? { ...r, color: hex } : r)));
            })
            .catch(() => {});
        }
      }
      // Depois da(s) primeira(s) foto(s), leva direto pro próximo campo que
      // realmente precisa de atenção — nome já vem sugerido sozinho, então
      // o que sobra é o preço. Só faz isso na primeira foto: se a pessoa já
      // tá preenchendo o resto e volta pra adicionar mais uma foto depois,
      // puxar o foco de volta seria mais irritante que útil.
      if (isEdit) {
        setTimeout(() => {
          priceInputRef.current?.focus();
          priceInputRef.current?.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
        }, 350);
      }
    }
  }

  function removeImage(i: number) {
    setTouched(true);
    const img = images[i];
    if (img.url) setRemovedUrls(prev => [...prev, img.url!]);
    setImages(prev => prev.filter((_, idx) => idx !== i));
  }

  function makeCover(i: number) {
    setTouched(true);
    setImages(prev => {
      const next = [...prev];
      const [chosen] = next.splice(i, 1);
      next.unshift(chosen);
      return next;
    });
  }

  const priceValid = !!price && parseBRL(price) > 0;
  const weightKgValid = parseDecimal(weightKg) > 0;

  // O aviso some sozinho assim que o campo fica certo.
  if (fieldError) {
    const ok = {
      fotos: images.length > 0,
      nome: !!name.trim(),
      preco: priceValid,
      peso: weightKgValid,
      cor: rows.length > 0 && !colorUnchosen && !colorPending,
    }[fieldError.field];
    if (ok) setFieldError(null);
  }

  function failField(field: FieldKey, msg: string, fieldKey: string) {
    setError('');
    setFieldError({ field, msg });
    if (!isEdit) setWizardStep({ fotos: 1, nome: 3, preco: 3, cor: 3, peso: 4 }[field]);
    vibrate([30, 60, 30]);
    // Espera o campo aparecer (o peso fica em "Mais campos") e leva até ele.
    setTimeout(() => {
      const el = document.getElementById(fid(fieldKey));
      el?.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
      (el as HTMLElement | null)?.focus?.({ preventScroll: true });
    }, 60);
  }

  // Só pro aviso na tela; o salvamento confere de novo com o estoque atual.
  const orphanedWithStock = isEdit
    ? removedVariants(
        initial!.id!,
        existingSkus,
        rows.map(r => variantIdFor(size, r.fabric)),
      ).comEstoque
    : [];

  function goNext() {
    if (wizardStep === 1 && images.length === 0) {
      return failField('fotos', 'Tire pelo menos uma foto do produto.', 'fotos');
    }
    if (wizardStep === 3) {
      if (!name.trim()) return failField('nome', 'Escreva o nome do produto.', 'nome');
      if (!priceValid) {
        return failField(
          'preco',
          price ? 'Preço inválido. Digite o valor, por exemplo 8990 para R$ 89,90.' : 'Digite o preço de venda.',
          'preco',
        );
      }
      if (colorUnchosen) {
        return failField('cor', 'Escreva o nome da cor.', colorFieldKey(rows[0]?.fabric ?? FABRICS[0]));
      }
      if (colorPending) return failField('cor', colorPendingMsg, colorFieldKey(rows[0]?.fabric ?? FABRICS[0]));
    }
    setFieldError(null);
    vibrate();
    setWizardStep(s => Math.min(WIZARD_STEPS.length, s + 1));
    window.scrollTo({ top: 0, behavior: smoothScroll() });
  }
  function goBack() {
    setFieldError(null);
    setWizardStep(s => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: smoothScroll() });
  }

  return {
    duplicateModalOpen,
    setDuplicateModalOpen,
    applyDuplicateSource,
    priceInputRef,
    handlePhotosCaptured,
    removeImage,
    makeCover,
    priceValid,
    weightKgValid,
    failField,
    orphanedWithStock,
    goNext,
    goBack,
  };
}

export type FormNavigation = ReturnType<typeof useFormNavigation>;
