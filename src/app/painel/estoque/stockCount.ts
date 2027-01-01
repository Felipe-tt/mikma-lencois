import { doc, updateDoc, increment, arrayUnion, serverTimestamp, writeBatch } from 'firebase/firestore';
import { useMemo, useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { useUnsavedGuard } from '@/lib/hooks/useUnsavedGuard';
import { notifyStock } from '@/lib/inventory/notifyStock';
import { loadSoldOnShelf } from '@/lib/inventory/soldOnShelf';
import { QUEUED_TEXT, savedOrQueued } from '@/lib/platform/queuedWrite';
import { plural } from '@/lib/shared/plural';

import type { StockMovements } from './stockMovements';
import { freeFromShelf, movedSince } from './stockQty';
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
  salePending,
  setSubview,
  savingCount,
  setSavingCount,
  showToast,
  baseLog,
  setThresholdSaved,
}: StockState & StockMovements) {
  const thresholdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dropDraft = (id: string) =>
    setThresholdDraft(d => {
      const { [id]: _, ...rest } = d;
      return rest;
    });
  async function saveThreshold(item: InventoryItem, typed: string) {
    const value = Number(typed);
    // Campo vazio (ou inválido) volta ao valor de antes: salvava zero, e a peça
    // só avisava quando já tinha acabado.
    if (!typed.trim() || !Number.isInteger(value) || value < 0) return dropDraft(item.id);
    if (value === item.lowStockThreshold) return;
    try {
      await updateDoc(doc(db, 'inventory', item.id), { lowStockThreshold: value });
      clearTimeout(thresholdTimer.current);
      setThresholdSaved(item.id);
      thresholdTimer.current = setTimeout(() => setThresholdSaved(null), 1600);
    } catch (err) {
      console.error('[estoque] aviso de estoque baixo', err);
      dropDraft(item.id);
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

  // Hora em que cada número foi contado: o que se moveu depois entra na conta.
  const countedAt = useRef<Record<string, number>>({});
  function setCounted(id: string, qty: number) {
    countedAt.current[id] = Date.now();
    setCountDraft(d => ({ ...d, [id]: qty }));
  }

  async function enterCountMode() {
    // Contar com venda marcada e não confirmada descontava a mesma peça duas vezes.
    if (salePending > 0) {
      setSubview('grade');
      await confirmDialog({
        message: 'Confirme as peças marcadas antes de contar',
        detail: `Você marcou ${plural(salePending, 'peça', 'peças')} em Vender / Chegou e ainda não confirmou. Confirme ou limpe e depois abra a contagem.`,
        alertOnly: true,
      });
      return;
    }
    setActionFor(null);
    countedAt.current = {};
    setCountDraft({});
    setMode('contagem');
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
      committed = await loadSoldOnShelf();
    } catch (err) {
      console.error('[estoque] falha ao ler pedidos pagos', err);
      showToast('Não deu pra conferir os pedidos pagos agora, tenta de novo.');
      return;
    }
    const target = (item: InventoryItem) => {
      const shelf = countDraft[item.id];
      if (shelf === undefined || !Number.isFinite(shelf)) return undefined;
      const moved = movedSince(item.history, countedAt.current[item.id] ?? Date.now());
      return freeFromShelf(shelf + moved, committed[item.id]);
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
      let result: 'saved' | 'queued' = 'saved';
      if (changed > 0) {
        const write = batch.commit();
        write.then(() => notifyStock(products)).catch(() => {});
        result = await savedOrQueued(write);
      }
      if (result === 'queued') showToast(QUEUED_TEXT);
      else {
        showToast(
          changed > 0
            ? `Contagem salva, ${changed} ${changed === 1 ? 'item atualizado' : 'itens atualizados'}.`
            : 'Nada mudou desde a última contagem.',
        );
      }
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
    setCounted,
    savingCountRef,
    saveCount,
    saveCountInner,
  };
}

export type StockCount = ReturnType<typeof useStockCount>;
