import { useMemo, useState, useRef } from 'react';

import { useSearchShortcut } from '@/components/panel/SearchShortcut';
import { useAuth } from '@/components/providers/AuthContext';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { writeLocal } from '@/lib/platform/safeStorage';
import { foldText } from '@/lib/shared/text';

import type { StockActionKind } from './stockQty';
import { type InventoryItem, VIEW_KEY, type MainView, readView } from './stockShared';
import { useWaiting } from './waiting';

// Itens, busca, visão escolhida, filtros, aviso de baixo e grupos por produto.
export function useStockState() {
  const { user } = useAuth();
  const { items, loading, loadError } = useInventoryItems<InventoryItem>('estoque');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef);
  const [mode, setMode] = useState<'dia' | 'contagem'>('dia');
  const savedView = useClientValue(readView, 'mapa');
  const [chosenView, setChosenView] = useState<MainView | null>(null);
  const mainView = chosenView ?? savedView;
  const [asList, setAsList] = useState(false);
  const subview: MainView | 'lista' = asList ? 'lista' : mainView;
  function setSubview(v: MainView | 'lista') {
    if (v === 'lista') {
      setAsList(true);
      return;
    }
    setAsList(false);
    setChosenView(v);
    writeLocal(VIEW_KEY, v);
  }

  // Modo dia-a-dia: qual item tem um formulário de ação aberto
  const [actionFor, setActionFor] = useState<{ id: string; kind: StockActionKind } | null>(null);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState<Record<string, string>>({});
  const [onlyLow, setOnlyLow] = useState(false);
  // Peças marcadas em Vender / Chegou e ainda não confirmadas.
  const [salePending, setSalePending] = useState(0);

  // Modo contagem geral
  const [countDraft, setCountDraft] = useState<Record<string, number>>({});
  const [savingCount, setSavingCount] = useState(false);

  const [toast, setToast] = useState<{ msg: string; onUndo?: () => void } | null>(null);

  function showToast(msg: string, onUndo?: () => void) {
    // Um objeto novo por aviso: duas vendas seguidas têm o mesmo texto e,
    // comparando só o texto, a contagem da primeira fechava a segunda.
    setToast({ msg, onUndo });
  }

  const available = (item: InventoryItem) => item.quantity - item.reserved;
  const isLow = (item: InventoryItem) => available(item) <= item.lowStockThreshold;
  // Quem pediu "Avise-me" só importa enquanto a peça está em falta: quando
  // chega, o aviso sai sozinho na hora seguinte.
  const requests = useWaiting(user?.uid);
  const waitingFor = (item: InventoryItem) => (available(item) <= 0 ? (requests[item.id] ?? 0) : 0);
  const waitingTotal = items.reduce((sum, i) => sum + waitingFor(i), 0);
  const filtered = items
    .filter(i => {
      if (!search) return true;
      const q = foldText(search);
      return (
        foldText(i.productName || '').includes(q) ||
        foldText(variantLabel(i.variant)).includes(q) ||
        foldText(i.sku || '').includes(q)
      );
    })
    .filter(i => !onlyLow || isLow(i));
  const lowCount = items.filter(isLow).length;
  // Os que acabaram vêm primeiro nos nomes do aviso.
  // Entre eles, primeiro o que mais gente está esperando.
  const lowItems = items
    .filter(isLow)
    .sort((a, b) => Number(available(a) > 0) - Number(available(b) > 0) || waitingFor(b) - waitingFor(a));
  const soldOutCount = lowItems.filter(i => available(i) <= 0).length;
  const lowProductNames = Array.from(new Set(lowItems.map(i => i.productName || i.productId)));
  const lowNames =
    lowProductNames.slice(0, 2).join(', ') +
    (lowProductNames.length > 2 ? ` e mais ${lowProductNames.length - 2}` : '');

  // Agrupa por produto (uma linha de várias variações fica muito mais fácil de escanear assim)
  const groups = useMemo(() => {
    const map = new Map<string, InventoryItem[]>();
    for (const item of filtered) {
      const key = item.productId || item.productName || item.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return Array.from(map.entries())
      .map(([productId, list]) => ({ productId, productName: list[0]?.productName || productId, list }))
      .sort((a, b) => a.productName.localeCompare(b.productName));
  }, [filtered]);

  return {
    user,
    items,
    loading,
    loadError,
    search,
    setSearch,
    searchRef,
    mode,
    setMode,
    visaoSalva: savedView,
    visaoEscolhida: chosenView,
    setVisaoEscolhida: setChosenView,
    principal: mainView,
    emLista: asList,
    setEmLista: setAsList,
    subview,
    setSubview,
    actionFor,
    setActionFor,
    submittingId,
    setSubmittingId,
    expandedId,
    setExpandedId,
    thresholdDraft,
    setThresholdDraft,
    onlyLow,
    setOnlyLow,
    salePending,
    setSalePending,
    countDraft,
    setCountDraft,
    savingCount,
    setSavingCount,
    toast,
    setToast,
    showToast,
    available,
    isLow,
    waitingFor,
    waitingTotal,
    filtered,
    lowCount,
    soldOutCount,
    lowItems,
    lowProductNames,
    lowNames,
    groups,
  };
}

export type StockState = ReturnType<typeof useStockState>;
