import { useState, useEffect } from 'react';

import { CATEGORIES, SIZES, DEFAULT_COMPOSITION, type Size } from '@/lib/catalog/productOptions';
import { getStaffPrefs } from '@/lib/staff/staffPrefs';

import type { ProductBasics } from './productBasics';

// Especificações (fios, composição, gramatura) e o último tipo usado.
export function useProductSpecs({
  initial,
  user,
  isEdit,
  setCategoryState,
  setSizeState,
  typeChosenRef,
}: ProductBasics) {
  const [yarnCount, setYarnCount] = useState(initial?.yarnCount ?? '');
  useEffect(() => {
    if (isEdit || !user) return;
    getStaffPrefs(user.uid)
      .then(prefs => {
        // Uma vez só: ao voltar para esta tela o Next refaz o efeito.
        if (typeChosenRef.current) return;
        typeChosenRef.current = true;
        if (prefs.lastYarnCount) setYarnCount(prefs.lastYarnCount);
        // Pré-carrega categoria, tamanho e tecidos do último produto
        // cadastrado por essa pessoa — não só dentro do mesmo lote (isso já
        // existia via "cadastrar outro"), mas também ao abrir a tela do
        // zero em outro dia. A maioria de quem cadastra em volume trabalha
        // em rajadas do mesmo tipo de produto, então começar já perto do
        // que a pessoa provavelmente quer poupa a repetição inteira dessas
        // escolhas — só ajusta o que muda (foto, nome, preço, cor).
        if (prefs.lastCategory && (CATEGORIES as readonly string[]).includes(prefs.lastCategory)) {
          setCategoryState(prefs.lastCategory as (typeof CATEGORIES)[number]);
        }
        if (prefs.lastSize && (SIZES as readonly string[]).includes(prefs.lastSize)) {
          setSizeState(prefs.lastSize as Size);
        }
      })
      .catch(() => {});
  }, [isEdit, user, setCategoryState, setSizeState, typeChosenRef]);

  // Produto novo já sai com a composição (todo produto é malha 100% algodão).
  const [composition, setComposition] = useState(initial?.composition ?? (isEdit ? '' : DEFAULT_COMPOSITION));
  const [weightGsm, setWeightGsm] = useState(initial?.weightGsm ? String(initial.weightGsm) : '');
  const [certifications, setCertifications] = useState(initial?.certifications?.join(', ') ?? '');
  const [moreOpen, setMoreOpen] = useState(false);
  const [specsOpen, setSpecsOpen] = useState(
    !!(initial?.yarnCount || initial?.composition || initial?.weightGsm || initial?.certifications?.length),
  );

  return {
    yarnCount,
    setYarnCount,
    composition,
    setComposition,
    weightGsm,
    setWeightGsm,
    certifications,
    setCertifications,
    moreOpen,
    setMoreOpen,
    specsOpen,
    setSpecsOpen,
  };
}

export type ProductSpecs = ReturnType<typeof useProductSpecs>;
