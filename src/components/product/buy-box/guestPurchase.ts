import { useCallback, useRef } from 'react';

import { savePendingPurchase, type PendingPurchase } from '@/lib/cart/pendingPurchase';
import { useOverlay } from '@/lib/hooks/useOverlay';

import type { BuyState } from './buyState';

// Modal de adicionado e a compra do visitante, que vira convidado na hora.
export function useGuestPurchase({
  product,
  startGuest,
  setAdding,
  setBuyingNow,
  setCartError,
  addedOpen,
  setAddedOpen,
  requireAuth,
  addedPanelRef,
  selectedVariant,
  qty,
}: BuyState) {
  const closeAdded = useCallback(() => setAddedOpen(false), [setAddedOpen]);
  const added = useOverlay({ open: addedOpen, onClose: closeAdded, panelRef: addedPanelRef });

  // Visitante clicou em comprar: a intenção fica guardada (pendingPurchase)
  // e é retomada quando a pessoa entra, nesta aba ou na aba aberta pelo
  // link de confirmação do cadastro, que volta para esta página.
  const replayedRef = useRef(false);
  // A mesma compra em memória, para o convidado criado agora (askLogin): o
  // produto entra mesmo com o localStorage bloqueado.
  const guestIntentRef = useRef<PendingPurchase | null>(null);

  // Visitante: vira convidado na hora (login anônimo, sem tela no meio) e a
  // compra segue sozinha pelo efeito acima. Antes o "Adicionar" abria o
  // login, e quem achava que precisava de cadastro desistia ali. O modal de
  // entrar só aparece se a sessão de convidado não abrir.
  async function askLogin(action: 'cart' | 'buy') {
    if (!selectedVariant) return;
    const pending = {
      productId: product.id,
      variantId: selectedVariant.id,
      qty,
      action,
      returnTo: window.location.pathname + window.location.search,
    };
    savePendingPurchase(pending);
    guestIntentRef.current = { ...pending, at: Date.now() };
    replayedRef.current = false;
    const busy = action === 'cart' ? setAdding : setBuyingNow;
    busy(true);
    if (await startGuest()) {
      // A sessão abriu; se a conta não chegar à tela (rede caiu no meio), o
      // botão não fica girando para sempre.
      setTimeout(() => {
        if (!replayedRef.current) busy(false);
      }, 15_000);
      return;
    }
    busy(false);
    guestIntentRef.current = null;
    // A conexão caiu no meio: o login nem carregaria (e a tela inteira
    // virava a de erro). Diz o que houve e o toque seguinte retoma.
    if (!navigator.onLine) {
      setCartError('Sem internet no momento. Toque de novo quando a conexão voltar.');
      return;
    }
    requireAuth(
      () => {},
      action === 'cart'
        ? 'Entre ou continue sem cadastro. Depois disso o produto já entra sozinho.'
        : 'Entre ou continue sem cadastro para finalizar a compra.',
      { allowGuest: true },
    );
  }

  return { closeAdded, added, replayedRef, guestIntentRef, askLogin };
}

export type GuestPurchase = ReturnType<typeof useGuestPurchase>;
