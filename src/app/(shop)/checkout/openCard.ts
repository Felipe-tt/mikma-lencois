import { useEffect } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { fetchSavedCards } from '@/lib/payments/savedCards.client';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';

import type { CheckoutState } from './checkoutState';
import type { PaymentState } from './paymentState';

// Pedido no cartão deixado aberto: cancelar e buscar os pendentes.
export function useOpenCard({
  user,
  isGuest,
  setSub,
  openCard,
  setOpenCard,
  setCardCancelling,
  setCardCancelErr,
  setPendingTick,
  setSavedCards,
  setCardChoice,
  cardTouchedRef,
}: CheckoutState & PaymentState) {
  async function cancelOpenCard() {
    if (!openCard) return;
    const { confirmed } = await confirmDialog({
      message: 'Cancelar este pedido?',
      detail: 'O pagamento no cartão não foi concluído. Esta ação não pode ser desfeita.',
      confirmLabel: 'Cancelar pedido',
      cancelLabel: 'Não cancelar',
      variant: 'danger',
    });
    if (!confirmed) return;
    setCardCancelling(true);
    setCardCancelErr('');
    try {
      const { res, data } = await callApi(`/api/orders/${openCard.id}/cancel`, { method: 'POST' });
      if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Não foi possível cancelar. Tente de novo.');
      setOpenCard(null);
    } catch (err) {
      setCardCancelErr(userMessage(err, 'Não foi possível cancelar. Tente de novo.'));
    } finally {
      setCardCancelling(false);
    }
  }

  useEffect(() => {
    if (!user || isGuest) return;
    let cancelled = false;
    fetchSavedCards()
      .then(cards => {
        if (cancelled) return;
        setSavedCards(cards);
        // Já vem escolhido o cartão padrão, como nas lojas grandes. Quem já
        // escolheu continua com o dele: a lista que chegava depois (internet
        // lenta, ou ao entrar de novo) fechava o cartão que estava digitando.
        setCardChoice(c => {
          if (cards.some(card => card.id === c)) return c;
          return cardTouchedRef.current ? 'new' : (cards[0]?.id ?? 'new');
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, isGuest, setCardChoice, setSavedCards, cardTouchedRef]);

  // Voltar do pagamento pelo botão do navegador restaura a página do cache
  // com o botão ainda em "enviando": libera de novo.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setSub(false);
        setPendingTick(t => t + 1);
      }
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [setSub, setPendingTick]);

  return { cancelOpenCard };
}

export type OpenCard = ReturnType<typeof useOpenCard>;
