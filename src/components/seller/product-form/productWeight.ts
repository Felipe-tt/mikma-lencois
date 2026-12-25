import { useState, useEffect, useMemo } from 'react';

import { SIZES, type Size } from '@/lib/catalog/productOptions';
import { STORE_DEFAULTS, type StoreSettings } from '@/lib/settings/storeSettings';

import type { ProductBasics } from './productBasics';

// Peso: preenchido pelo tamanho até alguém digitar.
export function useProductWeight({ initial, isEdit, storeSettings, size }: ProductBasics) {
  // ── Peso: auto-preenchido pelo tamanho selecionado (padrão configurável) ──
  // weightEditedManually trava o auto-preenchimento (usado tanto quando o
  // peso veio de uma FONTE — produto existente sendo editado, ou copiado
  // via "duplicar" — quanto quando a pessoa digitou o valor na mão).
  // weightTypedByHand distingue os dois casos: só fica true quando alguém
  // realmente digita no campo. Isso importa porque, ao trocar o tamanho de
  // propósito depois de carregar/copiar um peso de origem, faz sentido
  // voltar a seguir o padrão do tamanho novo — mas se a pessoa digitou o
  // peso na mão, esse valor é respeitado pra sempre, não importa o que
  // aconteça com o tamanho depois.
  const [initialSizeForWeight] = useState<Size>(() => (initial?.variants?.[0]?.size as Size) ?? SIZES[0]);
  const [weightKg, setWeightKg] = useState(initial?.weightKg ? String(initial.weightKg) : '');
  const [weightEditedManually, setWeightEditedManually] = useState(isEdit || !!initial?.weightKg);
  const [weightTypedByHand, setWeightTypedByHand] = useState(false);
  const [justAutoUpdatedWeight, setJustAutoUpdatedWeight] = useState(false);
  // Memo explícito: o preenchimento automático compara este objeto.
  const savedWeights = storeSettings?.defaultWeightsBySize;
  const defaultWeightsBySize = useMemo<StoreSettings['defaultWeightsBySize']>(
    () => ({ ...STORE_DEFAULTS.defaultWeightsBySize, ...savedWeights }),
    [savedWeights],
  );
  const [weightsModalOpen, setWeightsModalOpen] = useState(false);
  // Trocar o tamanho de propósito, com um peso que veio de origem (não
  // digitado), destrava o auto-preenchimento pro tamanho novo — sem isso,
  // duplicar um produto ou editar um já existente e depois mudar o
  // tamanho deixava o peso preso pra sempre no valor antigo.
  // Ajuste durante o render (sem effect), na troca de tamanho.
  const [sizeSeen, setSizeSeen] = useState<Size | null>(null);
  if (sizeSeen !== size) {
    setSizeSeen(size);
    if (weightEditedManually && !weightTypedByHand && size !== initialSizeForWeight) {
      setWeightEditedManually(false);
    }
  }
  // Preenchimento automático com destaque de 900 ms, também no render: roda
  // quando muda o tamanho, a trava ou a tabela de pesos padrão.
  const [weightSeen, setWeightSeen] = useState<{
    size: string;
    locked: boolean;
    table: StoreSettings['defaultWeightsBySize'];
  } | null>(null);
  if (
    !weightSeen ||
    weightSeen.size !== size ||
    weightSeen.locked !== weightEditedManually ||
    weightSeen.table !== defaultWeightsBySize
  ) {
    setWeightSeen({ size, locked: weightEditedManually, table: defaultWeightsBySize });
    const suggested = weightEditedManually
      ? undefined
      : defaultWeightsBySize[size as keyof typeof defaultWeightsBySize];
    if (suggested) {
      setWeightKg(String(suggested));
      setJustAutoUpdatedWeight(true);
    }
  }
  useEffect(() => {
    if (!justAutoUpdatedWeight) return;
    const t = setTimeout(() => setJustAutoUpdatedWeight(false), 900);
    return () => clearTimeout(t);
  }, [justAutoUpdatedWeight, weightSeen]);

  return {
    initialSizeForWeight,
    weightKg,
    setWeightKg,
    weightEditedManually,
    setWeightEditedManually,
    weightTypedByHand,
    setWeightTypedByHand,
    justAutoUpdatedWeight,
    setJustAutoUpdatedWeight,
    savedWeights,
    defaultWeightsBySize,
    weightsModalOpen,
    setWeightsModalOpen,
  };
}

export type ProductWeight = ReturnType<typeof useProductWeight>;
