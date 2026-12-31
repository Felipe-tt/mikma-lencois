import { doc, updateDoc, increment, arrayUnion, serverTimestamp } from 'firebase/firestore';
import { useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { notifyStock } from '@/lib/inventory/notifyStock';
import { loadSoldOnShelf } from '@/lib/inventory/soldOnShelf';
import { QUEUED_TEXT, savedOrQueued } from '@/lib/platform/queuedWrite';
import { plural } from '@/lib/shared/plural';
import { staffActor } from '@/lib/staff/staffActor';

import { freeFromShelf } from './stockQty';
import type { MovementLog, InventoryItem } from './stockShared';
import type { StockState } from './stockState';

/** O tipo vem sempre primeiro: só a anotação no lugar dele fazia a correção parecer venda. */
const withNote = (kind: string, note: string) => (note.trim() ? `${kind}: ${note.trim()}` : kind);

// Venda, entrada, correção e desfazer de um item, com o histórico.
export function useStockMovements({ user, setActionFor, setSubmittingId, showToast, available }: StockState) {
  function baseLog(type: 'in' | 'out', quantity: number, reason: string): MovementLog {
    return {
      type,
      quantity,
      reason,
      date: new Date().toISOString(),
      by: staffActor(user),
    };
  }

  /** Reverte uma movimentação específica já conhecida (nunca "a última do item"
   *  buscada de novo depois -- isso evitaria desfazer a coisa errada se o
   *  histórico já tiver mudado). Nunca apaga/edita o histórico original,
   *  só lança o inverso, então a trilha de auditoria continua íntegra. */
  async function reverseMovement(item: InventoryItem, log: MovementLog) {
    const reversedType = log.type === 'out' ? 'in' : 'out';
    try {
      const write = updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(reversedType === 'out' ? -log.quantity : log.quantity),
        history: arrayUnion(baseLog(reversedType, log.quantity, `Desfeito: ${log.reason}`)),
        updatedAt: serverTimestamp(),
      });
      write.then(() => notifyStock([item.productId])).catch(() => {});
      const queued = (await savedOrQueued(write)) === 'queued';
      showToast(queued ? QUEUED_TEXT : 'Desfeito.');
    } catch (err) {
      console.error('[estoque] falha ao desfazer', err);
      showToast('Não deu pra desfazer, tenta de novo.');
    }
  }

  /** `loss`: peça estragada ou perdida, que sai sem ser venda. */
  async function applyMovement(item: InventoryItem, type: 'in' | 'out', qty: number, reason: string, loss = false) {
    if (!Number.isFinite(qty) || qty <= 0) return;
    if (type === 'out') {
      const avail = available(item);
      if (qty > avail) {
        const { confirmed } = await confirmDialog({
          message: loss
            ? `Só tem ${plural(avail, 'peça', 'peças')} no estoque`
            : `Só tem ${avail} disponível pra venda`,
          detail: `Você está registrando ${qty}. O estoque vai ficar negativo. Continuar mesmo assim?`,
          confirmLabel: 'Continuar',
          variant: 'danger',
        });
        if (!confirmed) return;
      }
    }
    setSubmittingId(item.id);
    let kind = type === 'out' ? 'Venda presencial (loja física)' : 'Reposição de estoque';
    if (loss) kind = 'Estragou ou sumiu';
    const log = baseLog(type, qty, withNote(kind, reason));
    try {
      const write = updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(type === 'out' ? -qty : qty),
        history: arrayUnion(log),
        updatedAt: serverTimestamp(),
      });
      write.then(() => notifyStock([item.productId])).catch(() => {});
      const queued = (await savedOrQueued(write)) === 'queued';
      setActionFor(null);
      // Diz o que foi salvo e como ficou, em vez de só "Venda registrada".
      const remaining = available(item) + (type === 'out' ? -qty : qty);
      let what = type === 'out' ? 'Venda' : 'Chegada';
      if (loss) what = 'Perda';
      showToast(
        queued ? QUEUED_TEXT : `${what} de ${qty} salva. Agora: ${plural(remaining, 'peça', 'peças')} para vender.`,
        () => reverseMovement(item, log),
      );
    } catch (err) {
      console.error('[estoque] falha ao registrar movimentação', err);
      showToast('Não deu pra salvar, tenta de novo.');
    } finally {
      setSubmittingId(null);
    }
  }

  /** `shelf`: quantas tem na loja, contando na mão (com as já vendidas que ainda não saíram). */
  async function applyCorrection(item: InventoryItem, shelf: number, reason: string) {
    if (!Number.isFinite(shelf) || shelf < 0) return;
    setSubmittingId(item.id);
    let newQty: number;
    try {
      newQty = freeFromShelf(shelf, (await loadSoldOnShelf())[item.id]);
    } catch (err) {
      console.error('[estoque] falha ao ler pedidos pagos', err);
      setSubmittingId(null);
      showToast('Não deu pra conferir os pedidos pagos agora, tenta de novo.');
      return;
    }
    const diff = newQty - item.quantity;
    if (diff === 0) {
      setSubmittingId(null);
      setActionFor(null);
      showToast('O número já estava certo.');
      return;
    }
    const log = baseLog(diff > 0 ? 'in' : 'out', Math.abs(diff), withNote('Correção manual de contagem', reason));
    try {
      // Grava a diferença em relação ao que estava na tela, não o valor
      // absoluto: um pagamento confirmado entre abrir o formulário e salvar
      // já debitou a peça, e o valor absoluto apagava esse débito.
      const write = updateDoc(doc(db, 'inventory', item.id), {
        quantity: increment(diff),
        history: arrayUnion(log),
        updatedAt: serverTimestamp(),
      });
      write.then(() => notifyStock([item.productId])).catch(() => {});
      const queued = (await savedOrQueued(write)) === 'queued';
      setActionFor(null);
      showToast(queued ? QUEUED_TEXT : `Número corrigido. Agora: ${plural(newQty, 'peça', 'peças')} para vender.`, () =>
        reverseMovement(item, log),
      );
    } catch (err) {
      console.error('[estoque] falha ao corrigir', err);
      showToast('Não deu pra salvar, tenta de novo.');
    } finally {
      setSubmittingId(null);
    }
  }

  /** Desfaz só a última movimentação de um item, lançando o inverso dela -
   *  nunca apaga/edita o histórico existente, então a trilha de auditoria
   *  continua íntegra (dá pra ver que algo foi desfeito, e quando). */
  async function undoLast(item: InventoryItem) {
    // Última movimentação de peças: correções de reserva da auditoria
    // ('adjust') não se desfazem por aqui.
    // Movimentações de pedido (venda online, cancelamento) também ficam de
    // fora: desfazê-las aqui deixaria o estoque diferente do pedido.
    const last = [...(item.history ?? [])].reverse().find(m => (m.type === 'in' || m.type === 'out') && !m.source);
    if (!last) return;
    const { confirmed } = await confirmDialog({
      message: `Desfazer "${last.type === 'out' ? '−' : '+'}${last.quantity} · ${last.reason}"?`,
      confirmLabel: 'Desfazer',
      cancelLabel: 'Não desfazer',
      variant: 'danger',
    });
    if (!confirmed) return;
    setSubmittingId(item.id);
    try {
      await reverseMovement(item, last);
    } finally {
      setSubmittingId(null);
    }
  }

  function quickSale(item: InventoryItem) {
    applyMovement(item, 'out', 1, '');
  }
  function quickRestock(item: InventoryItem) {
    applyMovement(item, 'in', 1, '');
  }

  // "Avisar quando restar" salva ao sair do campo. Antes salvava calado (e
  // uma falha sumia sem aviso): agora o rótulo vira "Salvo" por um instante,
  // no mesmo lugar, e um erro aparece no aviso de baixo.
  const [thresholdSaved, setThresholdSaved] = useState<string | null>(null);
  return {
    baseLog,
    reverseMovement,
    applyMovement,
    applyCorrection,
    undoLast,
    quickSale,
    quickRestock,
    thresholdSaved,
    setThresholdSaved,
  };
}

export type StockMovements = ReturnType<typeof useStockMovements>;
