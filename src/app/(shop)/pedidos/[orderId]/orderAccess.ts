import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { guestAccessUid, openGuestAccess } from '@/lib/auth/guestAccess.client';
import { trackPurchase } from '@/lib/content/analytics';
import { db } from '@/lib/firebase/db';
import { awaitsServer, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { requestNewPix } from '@/lib/orders/requestNewPix';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import type { Order } from '@/types';

import type { CustomerOrderState } from './orderState';

// Abrir o pedido pelo link do e-mail, ouvir as mudanças, gerar outro PIX e confirmar o recebimento.
export function useOrderAccess({
  orderId,
  user,
  loading,
  listenTry,
  setListenTry,
  order,
  setOrder,
  prevStatusRef,
  setJustPaid,
  setConfirmingReceived,
  setConfirmReceivedError,
  setNotFound,
  setNewPix,
  setPixLoading,
  setPixError,
  opening,
  setOpening,
  setAccessError,
  setOpenedUid,
}: CustomerOrderState) {
  const accessTried = useRef(false);
  // Conta de verdade aberta aqui: o link não troca de sessão sozinho.
  const accountHere = !!user && !user.isAnonymous;
  useEffect(() => {
    if (loading || accessTried.current || !opening) return;
    accessTried.current = true;
    const token = new URLSearchParams(window.location.search).get('acesso') ?? '';
    const done = () => {
      window.history.replaceState(null, '', window.location.pathname);
      setOpening(false);
    };
    if (accountHere) {
      // Só aparece se o pedido não for desta conta (senão ele abre normalmente).
      queueMicrotask(() => {
        setAccessError(
          'Este pedido foi feito sem cadastro. Saia da sua conta neste aparelho e abra o link do e-mail de novo.',
        );
        done();
      });
      return;
    }
    if (user && guestAccessUid(token) === user.uid) {
      queueMicrotask(done);
      return;
    }
    openGuestAccess(token)
      .then(() => {
        setOpenedUid(guestAccessUid(token));
        // Se a sessão não chegar (rede caiu), volta o cartão de acesso.
        setTimeout(() => setOpenedUid(null), 10_000);
      })
      .catch(err => setAccessError(userMessage(err, 'Não deu para abrir o pedido. Tente de novo.')))
      .finally(done);
  }, [loading, opening, accountHere, user, setAccessError, setOpenedUid, setOpening]);

  useEffect(() => {
    if (!user || !orderId) return;
    // Sem as mudanças de metadados, o "não existe" que já estava no cache
    // (pedido apagado, link reaberto pela equipe), confirmado pelo servidor,
    // não gerava evento: esqueleto eterno.
    return onSnapshot(
      doc(db, 'orders', orderId),
      WAIT_FOR_SERVER,
      snap => {
        // Pedido recém-criado no servidor ainda não está no cache do aparelho:
        // só diz que não achou com a resposta do servidor (antes piscava a
        // tela de acesso ao pedido logo depois de comprar).
        if (!snap.exists()) {
          if (!awaitsServer(true, snap)) setNotFound(true);
          return;
        }
        setNotFound(false);
        const data = { id: snap.id, ...snap.data() } as Order;
        // Pago com a página aberta: mostra a confirmação animada no lugar do PIX.
        const was = prevStatusRef.current;
        prevStatusRef.current = data.status;
        if ((was === 'pending_payment' || was === 'payment_expired') && data.status === 'paid') setJustPaid(true);
        // Voltou do pagamento com cartão já aprovado (?pago=1): mesma confirmação.
        if (was === null && data.status === 'paid' && new URLSearchParams(window.location.search).get('pago') === '1') {
          setJustPaid(true);
          window.history.replaceState(null, '', window.location.pathname);
        }
        setOrder(data);
        if (
          data.status === 'paid' ||
          data.status === 'preparing' ||
          data.status === 'shipped' ||
          data.status === 'delivered'
        ) {
          trackPurchase({
            orderId: data.id,
            totalCents: data.totalCents,
            items: data.items.map(i => ({
              sku: i.sku,
              productId: i.productId,
              productName: i.productName,
              unitPriceCents: i.unitPrice,
              quantity: i.quantity,
            })),
          });
        }
      },
      () => {
        // Sem permissão: pedido de outra conta, ou ainda passando do convidado.
        if (listenTry < 2) setTimeout(() => setListenTry(n => n + 1), 2500);
        else setNotFound(true);
      },
    );
  }, [user, orderId, listenTry, prevStatusRef, setJustPaid, setListenTry, setNotFound, setOrder]);

  async function generatePix() {
    if (!order) return;
    setPixLoading(true);
    setPixError('');
    try {
      setNewPix(await requestNewPix(order.id));
    } catch (err) {
      setPixError(userMessage(err, 'Não foi possível gerar o PIX. Tente novamente.'));
    } finally {
      setPixLoading(false);
    }
  }

  async function confirmReceived() {
    if (!order || !user) return;
    const { confirmed } = await confirmDialog({
      message: 'Já recebeu o pedido?',
      detail: 'O pedido fica marcado como entregue.',
      confirmLabel: 'Já recebi',
    });
    if (!confirmed) return;

    setConfirmingReceived(true);
    setConfirmReceivedError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/confirm-received`, { method: 'POST' });
      if (!res.ok) {
        setConfirmReceivedError(data.error ?? 'Não foi possível confirmar. Tente de novo.');
        return;
      }
      // onSnapshot já ativo na página atualiza a tela sozinho.
    } catch (err) {
      setConfirmReceivedError(userMessage(err, 'Erro de conexão. Verifique sua internet e tente novamente.'));
    } finally {
      setConfirmingReceived(false);
    }
  }

  return { accessTried, accountHere, generatePix, confirmReceived };
}

export type OrderAccess = ReturnType<typeof useOrderAccess>;
