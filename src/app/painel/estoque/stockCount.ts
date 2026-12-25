import {
  collection,
  doc,
  updateDoc,
  getDocs,
  query,
  where,
  increment,
  arrayUnion,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useMemo, useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { avisarEstoque } from '@/lib/inventory/avisarEstoque';
import { expandStockLines } from '@/lib/inventory/orderStockLines';

import type { StockMovements } from './stockMovements';
import type { InventoryItem } from './stockShared';
import type { StockState } from './stockState';

// Estoque mínimo e o modo de contagem: entrar, sair e salvar.
export function useStockCount({
  items,
  mode,
  setMode,
  setActionFor,
  setThresholdDraft,
  countDraft,
  setCountDraft,
  savingCount,
  setSavingCount,
  showToast,
  baseLog,
  setThresholdSaved,
}: StockState & StockMovements) {
  const thresholdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  async function saveThreshold(item: InventoryItem, value: number) {
    if (!Number.isFinite(value) || value < 0 || value === item.lowStockThreshold) return;
    try {
      await updateDoc(doc(db, 'inventory', item.id), { lowStockThreshold: value });
      clearTimeout(thresholdTimer.current);
      setThresholdSaved(item.id);
      thresholdTimer.current = setTimeout(() => setThresholdSaved(null), 1600);
    } catch (err) {
      console.error('[estoque] aviso de estoque baixo', err);
      setThresholdDraft(d => {
        const { [item.id]: _, ...rest } = d;
        return rest;
      });
      showToast('Não deu pra salvar o aviso. Tenta de novo.');
    }
  }

  const changedCount = useMemo(
    () =>
      Object.entries(countDraft).filter(([id, v]) => {
        const item = items.find(i => i.id === id);
        return item && v !== item.quantity;
      }).length,
    [countDraft, items],
  );

  // Contagem em andamento se perdia ao tocar em outra aba do painel.
  useUnsavedGuard(mode === 'contagem' && changedCount > 0 && !savingCount, {
    message: 'Sair sem salvar a contagem?',
    detail: `${changedCount} ${changedCount === 1 ? 'item contado ainda não foi salvo' : 'itens contados ainda não foram salvos'}.`,
  });

  async function exitCountMode() {
    if (changedCount > 0) {
      const { confirmed } = await confirmDialog({
        message: 'Sair da contagem sem salvar?',
        detail: `${changedCount} ${changedCount === 1 ? 'item contado vai' : 'itens contados vão'} se perder.`,
        confirmLabel: 'Sair sem salvar',
        cancelLabel: 'Continuar contando',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setCountDraft({});
    setMode('dia');
  }

  function enterCountMode() {
    setActionFor(null);
    setCountDraft({});
    setMode('contagem');
  }

  // Peças de pedidos pagos/em separação ainda estão na prateleira, mas já
  // saíram do estoque do site (são descontadas no pagamento). A contagem
  // física inclui essas peças, então elas são descontadas aqui: antes iam
  // direto pro estoque e o site vendia de novo o que já estava vendido.
  async function loadCommitted(): Promise<Record<string, number>> {
    const snap = await getDocs(query(collection(db, 'orders'), where('status', 'in', ['paid', 'preparing'])));
    const out: Record<string, number> = {};
    for (const d of snap.docs) {
      const lines = expandStockLines((d.data().items ?? []) as Parameters<typeof expandStockLines>[0]);
      for (const line of lines) out[line.sku] = (out[line.sku] ?? 0) + line.quantity;
    }
    return out;
  }

  // Trava desde o primeiro toque: a leitura dos pedidos e o confirm vêm
  // antes do setSavingCount, e um toque duplo nesse meio tempo gravava a
  // contagem duas vezes (histórico com movimentações em dobro).
  const savingCountRef = useRef(false);
  async function saveCount() {
    if (savingCountRef.current) return;
    savingCountRef.current = true;
    try {
      await saveCountInner();
    } finally {
      savingCountRef.current = false;
    }
  }

  async function saveCountInner() {
    let committed: Record<string, number>;
    try {
      committed = await loadCommitted();
    } catch (err) {
      console.error('[estoque] falha ao ler pedidos pagos', err);
      showToast('Não deu pra conferir os pedidos pagos agora, tenta de novo.');
      return;
    }
    const target = (item: { id: string }) => {
      const shelf = countDraft[item.id];
      if (shelf === undefined || !Number.isFinite(shelf)) return undefined;
      return Math.max(0, shelf - (committed[item.id] ?? 0));
    };
    const bigJumps = items.filter(item => {
      const v = target(item);
      return v !== undefined && Math.abs(v - item.quantity) >= 50;
    });
    if (bigJumps.length > 0) {
      const { confirmed } = await confirmDialog({
        message: `${bigJumps.length === 1 ? 'Um item teve' : `${bigJumps.length} itens tiveram`} uma mudança de 50 unidades ou mais`,
        detail: `Ex: "${bigJumps[0].productName}" de ${bigJumps[0].quantity} para ${target(bigJumps[0])}. Confere se não foi erro de digitação. Salvar mesmo assim?`,
        confirmLabel: 'Salvar mesmo assim',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setSavingCount(true);
    try {
      const batch = writeBatch(db);
      let changed = 0;
      const products: string[] = [];
      for (const item of items) {
        const newQty = target(item);
        if (newQty === undefined || newQty === item.quantity) continue;
        const diff = newQty - item.quantity;
        changed++;
        products.push(item.productId);
        // Diferença, não valor absoluto: um pagamento confirmado entre a
        // leitura dos pedidos e o commit já debitou a peça; gravar newQty
        // apagava esse débito e criava estoque fantasma.
        batch.update(doc(db, 'inventory', item.id), {
          quantity: increment(diff),
          history: arrayUnion(baseLog(diff > 0 ? 'in' : 'out', Math.abs(diff), 'Contagem geral do estoque')),
          updatedAt: serverTimestamp(),
        });
      }
      if (changed > 0) {
        await batch.commit();
        avisarEstoque(products);
      }
      showToast(
        changed > 0
          ? `Contagem salva, ${changed} ${changed === 1 ? 'item atualizado' : 'itens atualizados'}.`
          : 'Nada mudou desde a última contagem.',
      );
      setMode('dia');
    } catch (err) {
      console.error('[estoque] falha ao salvar contagem', err);
      showToast('Não deu pra salvar a contagem, tenta de novo.');
    } finally {
      setSavingCount(false);
    }
  }

  return {
    thresholdTimer,
    saveThreshold,
    changedCount,
    exitCountMode,
    enterCountMode,
    loadCommitted,
    savingCountRef,
    saveCount,
    saveCountInner,
  };
}

export type StockCount = ReturnType<typeof useStockCount>;
