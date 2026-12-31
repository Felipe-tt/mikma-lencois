import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { CATEGORIES, SIZES, type Size } from '@/lib/catalog/productOptions';
import { siteRuleFrom, type SitePriceRule } from '@/lib/catalog/sitePrice';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { centsToInput } from '@/lib/shared/parseBRL';

import { NO_SITE_MARKUP, defaultPillowcases } from './shared';
import type { Props } from './shared';

// Campos principais do produto: nome, preço, categoria, tamanho e fronhas.
export function useProductBasics(initial: Props['initial']) {
  // id dos campos único por tela: o Next guarda a edição anterior escondida
  // na página, e dois #prod-preco faziam o rótulo e o foco do erro irem
  // para o campo da tela velha.
  const uid = useId();
  const fid = (key: string) => `${uid}prod-${key}`;
  const router = useRouter();
  const { user } = useAuth();
  const isEdit = !!initial?.id;
  // Edição sem salvar pergunta antes de sair pela barra de baixo ou pelo
  // menu. Produto novo não precisa: o rascunho fica salvo no aparelho.
  const [touched, setTouched] = useState(false);
  // Na fase de "bolha", depois do onChange do campo: na fase de captura o
  // re-render vinha antes e o React devolvia o valor antigo ao campo (o
  // primeiro caractere digitado no formulário sumia).
  const markTouched = () => {
    if (!touched) setTouched(true);
  };

  const [name, setName] = useState(initial?.name ?? '');
  const [nameEditedManually, setNameEditedManually] = useState(isEdit);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [price, setPrice] = useState(initial?.price ? centsToInput(initial.storePrice ?? initial.price) : '');
  // Acréscimo do site (Configurações): o campo é o preço da loja física.
  const { data: storeSettings, status: settingsStatus } = useStoreSettings();
  const priceRuleReady = settingsStatus === 'ready';
  const priceRule: SitePriceRule = storeSettings ? siteRuleFrom(storeSettings) : NO_SITE_MARKUP;
  const [category, setCategoryState] = useState(initial?.category ?? CATEGORIES[0]);
  // Tipo ou tamanho já escolhidos (na tela, no rascunho ou na cópia): o último
  // tipo usado, que chega depois pela rede, não troca mais a escolha.
  const typeChosenRef = useRef(false);
  const setCategory = (c: (typeof CATEGORIES)[number]) => {
    typeChosenRef.current = true;
    setCategoryState(c);
  };
  const [tags, setTags] = useState(initial?.tags?.join(', ') ?? '');
  const [active, setActive] = useState(initial?.active ?? true);

  // ── Tamanho: campo único do produto (não mais por variação) ──
  // Detecta se um produto legado tem variações de tamanhos diferentes
  // (não deveria existir, dado que o SKU já é size+fabric, mas se existir
  // por algum motivo, avisa que salvar vai unificar tudo pro tamanho
  // escolhido abaixo).
  const initialSizes = new Set((initial?.variants ?? []).map(v => v.size));
  const [size, setSizeState] = useState<Size>((initial?.variants?.[0]?.size as Size) ?? SIZES[0]);
  const setSize = (s: Size) => {
    typeChosenRef.current = true;
    setSizeState(s);
  };
  const hasMixedLegacySizes = isEdit && initialSizes.size > 1;

  // Fronhas do Jogo de Cama: segue o tamanho (berço e solteiro vêm com 1,
  // o resto com 2) até alguém mudar à mão em "Mudar".
  const [pillowcaseOverride, setPillowcaseOverride] = useState<number | null>(
    initial?.fronhaCount && initial.fronhaCount !== defaultPillowcases(size) ? initial.fronhaCount : null,
  );
  const pillowcaseCount = pillowcaseOverride ?? defaultPillowcases(size);
  const setPillowcaseCount = (n: number) => setPillowcaseOverride(n);
  const [pillowcaseOpen, setPillowcaseOpen] = useState(pillowcaseOverride !== null);

  return {
    fid,
    initial,
    router,
    user,
    isEdit,
    touched,
    setTouched,
    markTouched,
    name,
    setName,
    nameEditedManually,
    setNameEditedManually,
    description,
    setDescription,
    price,
    setPrice,
    storeSettings,
    priceRule,
    priceRuleReady,
    category,
    setCategory,
    setCategoryState,
    setSizeState,
    typeChosenRef,
    tags,
    setTags,
    active,
    setActive,
    initialSizes,
    size,
    setSize,
    hasMixedLegacySizes,
    fronhaOverride: pillowcaseOverride,
    setFronhaOverride: setPillowcaseOverride,
    fronhaCount: pillowcaseCount,
    setFronhaCount: setPillowcaseCount,
    fronhaOpen: pillowcaseOpen,
    setFronhaOpen: setPillowcaseOpen,
  };
}

export type ProductBasics = ReturnType<typeof useProductBasics>;
