'use client';

import { useEffect, useState } from 'react';

import { defaultReturnMethod, returnMethodOptions, type ReturnMethod } from '@/lib/returns/returnRequest';
import type { Order } from '@/types';

type ReturnKind = 'troca' | 'devolucao' | 'defeito';

/**
 * Rascunho do formulário de troca nesta aba: recarregar a página, voltar do
 * guia de tamanhos ou entrar de novo depois da sessão expirar não apaga o
 * que a pessoa já escolheu e escreveu. As fotos não cabem aqui (ficam só na
 * memória): guarda quantas eram, para avisar que precisam ser escolhidas.
 */
interface Draft {
  open: boolean;
  type: ReturnKind;
  reason: string;
  reasonCode: string;
  qty: Record<string, number>;
  unused: boolean;
  method: ReturnMethod;
  fotos: number;
}

const draftKey = (orderId: string) => `mikma-troca:${orderId}`;

function readDraft(orderId: string): Partial<Draft> | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(orderId)) ?? 'null') as Partial<Draft> | null;
    return d && typeof d === 'object' ? d : null;
  } catch {
    return null;
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

export function useReturnDraft(order: Order, photoCount: number) {
  const [draft] = useState(() => readDraft(order.id));
  const [open, setOpen] = useState(draft?.open === true);
  const [type, setType] = useState<ReturnKind>(() =>
    draft?.type === 'devolucao' || draft?.type === 'defeito' ? draft.type : 'troca',
  );
  const [reason, setReason] = useState(() => text(draft?.reason));
  const [reasonCode, setReasonCode] = useState(() => text(draft?.reasonCode));
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      order.items.map(i => {
        const saved = draft?.qty?.[i.sku];
        if (typeof saved === 'number') return [i.sku, saved];
        return [i.sku, order.items.length === 1 ? i.quantity : 0];
      }),
    ),
  );
  const [unused, setUnused] = useState(draft?.unused === true);
  const [method, setMethod] = useState<ReturnMethod>(() =>
    draft?.method && returnMethodOptions(order).includes(draft.method) ? draft.method : defaultReturnMethod(order),
  );
  // Voltou do rascunho com fotos que não puderam ser guardadas.
  const [lostPhotos, setLostPhotos] = useState((draft?.fotos ?? 0) > 0);
  // Enviado: o rascunho some (um novo pedido começa do zero).
  const [justSent, setJustSent] = useState(false);

  useEffect(() => {
    try {
      if (justSent) sessionStorage.removeItem(draftKey(order.id));
      else {
        const d: Draft = { open, type, reason, reasonCode, qty, unused, method, fotos: photoCount };
        sessionStorage.setItem(draftKey(order.id), JSON.stringify(d));
      }
    } catch {
      /* sem storage: segue sem rascunho */
    }
  }, [order.id, justSent, open, type, reason, reasonCode, qty, unused, method, photoCount]);

  return {
    open,
    setOpen,
    type,
    setType,
    reason,
    setReason,
    reasonCode,
    setReasonCode,
    qty,
    setQty,
    unused,
    setUnused,
    method,
    setMethod,
    lostPhotos,
    setLostPhotos,
    justSent,
    setJustSent,
  };
}

/**
 * Token de quem está logado agora: depois de entrar de novo (sessão
 * expirada), o usuário guardado na tela ainda tinha o token recusado.
 */
export async function currentToken(fallback: { getIdToken: () => Promise<string> }): Promise<string> {
  const { auth } = await import('@/lib/firebase/client');
  return (auth.currentUser ?? fallback).getIdToken();
}
