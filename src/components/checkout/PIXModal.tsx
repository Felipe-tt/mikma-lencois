'use client';
import { doc, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconLock } from '@/components/ui/Icon';
import { trackPurchase } from '@/lib/content/analytics';
import { db } from '@/lib/firebase/db';
import { useOverlay, OVERLAY_EXIT_MS } from '@/lib/hooks/useOverlay';
import { requestNewPix } from '@/lib/orders/requestNewPix';
import { userMessage } from '@/lib/platform/userMessage';
import { formatCurrency } from '@/lib/utils/format';

import { PaidCheck, PixPayBlock, useCountdown } from './PixPayBlock';

interface Props {
  qrCode: string;
  copyPaste: string;
  totalCents: number;
  orderId: string;
  expiresAt?: string;
  onClose: () => void;
}

/** refunded: pago e depois cancelado (o valor volta para o cliente). */
type PaymentStatus = 'pending' | 'confirmed' | 'expired' | 'failed' | 'refunded';

function usePaymentStatus(orderId: string, totalCents: number): PaymentStatus {
  const [status, setStatus] = useState<PaymentStatus>('pending');
  // O pedido muda de status várias vezes depois de pago (preparando,
  // enviado...); a compra só pode ser registrada no analytics uma vez.
  const tracked = useRef(false);
  useEffect(() => {
    if (!orderId) return;
    const unsub = onSnapshot(doc(db, 'orders', orderId), snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      const s = data.status as string;
      if (s === 'paid' || s === 'preparing' || s === 'shipped' || s === 'delivered') {
        setStatus('confirmed');
        if (tracked.current) return;
        tracked.current = true;
        const items = (data.items ?? []) as Array<{
          sku: string;
          productId: string;
          productName: string;
          unitPrice: number;
          quantity: number;
        }>;
        trackPurchase({
          orderId,
          totalCents,
          shippingCents: data.shippingCents,
          items: items.map(i => ({
            sku: i.sku,
            productId: i.productId,
            productName: i.productName,
            unitPriceCents: i.unitPrice,
            quantity: i.quantity,
          })),
        });
      } else if (s === 'cancelled') {
        // Pago e cancelado depois: antes dizia "o pagamento não foi
        // identificado", com o dinheiro já recebido e voltando.
        setStatus((data.payment as { paidAt?: unknown } | undefined)?.paidAt ? 'refunded' : 'failed');
      } else if (s === 'payment_expired') {
        setStatus('expired');
      } else if (s === 'pending_payment') {
        setStatus('pending');
      }
    });
    return unsub;
  }, [orderId, totalCents]);
  return status;
}

export function PIXModal({
  qrCode: initialQr,
  copyPaste: initialCopy,
  totalCents: initialTotal,
  orderId,
  expiresAt: initialExpires,
  onClose,
}: Props) {
  const [pix, setPix] = useState({
    qrCode: initialQr,
    copyPaste: initialCopy,
    expiresAt: initialExpires,
    totalCents: initialTotal,
  });
  const { qrCode, copyPaste, expiresAt, totalCents } = pix;
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState('');
  const [open, setOpen] = useState(true);
  const panelRef = useRef<HTMLDivElement>(null);
  // Quem renderiza o modal o desmonta ao chamar onClose; espera a saída
  // terminar antes de avisar, senão ele some de uma vez.
  const finishClose = () => {
    setOpen(false);
    setTimeout(onClose, OVERLAY_EXIT_MS);
  };
  // O modal ganha uma entrada no histórico: o voltar do celular fecha o
  // modal (e leva ao pedido) em vez de sair do site. Fechar pelo botão,
  // tocando fora ou arrastando para baixo também passa pelo histórico,
  // para não sobrar uma entrada a mais.
  const pushedRef = useRef(false);
  const closingRef = useRef(false);
  const finishRef = useRef(finishClose);
  useEffect(() => {
    finishRef.current = finishClose;
  });
  // Junto com a montagem: num efeito comum, um voltar rápido chegava antes da
  // entrada no histórico e saía do site com o PIX na tela.
  useLayoutEffect(() => {
    // StrictMode roda o efeito duas vezes em dev: uma entrada só.
    if (!pushedRef.current) {
      window.history.pushState(window.history.state, '', window.location.href);
      pushedRef.current = true;
    }
    const onPop = () => {
      pushedRef.current = false;
      if (closingRef.current) return;
      closingRef.current = true;
      finishRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const requestClose = () => {
    if (!open || closingRef.current) return;
    if (pushedRef.current) {
      window.history.back();
      return;
    }
    closingRef.current = true;
    finishClose();
  };
  const { mounted, state } = useOverlay({ open, onClose: requestClose, panelRef });
  const drag = useSheetDrag(panelRef, requestClose);
  const secondsLeft = useCountdown(expiresAt);
  const paymentStatus = usePaymentStatus(orderId, totalCents);
  const expired = secondsLeft === 0 || paymentStatus === 'expired';
  const confirmed = paymentStatus === 'confirmed';
  const refunded = paymentStatus === 'refunded';
  const failed = paymentStatus === 'failed' || refunded;

  const total = formatCurrency(totalCents);

  async function regenerate() {
    setRegenerating(true);
    setRegenError('');
    try {
      const next = await requestNewPix(orderId);
      setPix({
        qrCode: next.qrCode,
        copyPaste: next.copyPaste,
        expiresAt: next.expiresAt,
        totalCents: next.totalCents ?? totalCents,
      });
    } catch (err) {
      setRegenError(userMessage(err, 'Não foi possível gerar o PIX. Tente novamente.'));
    } finally {
      setRegenerating(false);
    }
  }

  if (!mounted) return null;

  return createPortal(
    <div
      className="overlay-backdrop fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4"
      data-state={state}
      onClick={e => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pix-modal-title"
        data-variant="responsive"
        className="bg-paper overlay-panel flex max-h-[95dvh] w-full flex-col overflow-hidden rounded-t-3xl pb-[env(safe-area-inset-bottom)] shadow-2xl sm:max-h-[90vh] sm:max-w-md sm:rounded-3xl sm:pb-0"
      >
        {/* Alça e cabeçalho: arrastar para baixo fecha, no celular. */}
        <div {...drag} className="shrink-0 touch-none sm:touch-auto">
          <span
            aria-hidden="true"
            className="mx-auto mt-2.5 mb-0.5 block h-1 w-10 shrink-0 rounded-full bg-mist-d sm:hidden"
          />

          {/* ── Header ── */}
          <div className="border-mist flex shrink-0 items-start justify-between gap-3 border-b px-6 pt-6 pb-5">
            <div>
              <p className="mb-1 text-[13px] font-medium text-faint">Pedido #{orderId.slice(-8).toUpperCase()}</p>
              <h2 id="pix-modal-title" className="font-display text-2xl leading-tight font-normal text-ink">
                {confirmed ? 'Pagamento confirmado' : 'Pague com PIX'}
              </h2>
            </div>
            <div className="shrink-0 text-right">
              <p className="mb-0.5 text-[13px] text-faint">Total</p>
              <p className={`font-display text-xl leading-none ${confirmed ? 'text-emerald-700' : 'text-ink'}`}>
                {total}
              </p>
            </div>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto">
          {/* Leitor de tela: anuncia só a mudança de situação. Antes o corpo
              inteiro era a região viva e o relógio do PIX era lido a cada
              segundo. */}
          <p role="status" className="sr-only">
            {confirmed
              ? 'Pagamento recebido. Seu pedido foi confirmado.'
              : refunded || failed
                ? 'Pedido cancelado.'
                : expired
                  ? 'Código PIX expirado.'
                  : ''}
          </p>
          <div className="flex flex-col items-center gap-5 px-6 py-6">
            {/* ── CONFIRMADO ── */}
            {confirmed && (
              <div className="flex w-full animate-fade-in flex-col items-center gap-4 py-4 text-center">
                <PaidCheck />
                <div>
                  <h3 className="mb-1 text-lg font-semibold text-ink">Pagamento recebido!</h3>
                  <p className="max-w-[28ch] text-sm leading-relaxed text-mid">
                    Seu pedido está confirmado. Avisamos por e-mail quando ele for separado e enviado.
                  </p>
                </div>
                {/* ?pago=1: a página do pedido abre com a confirmação, como no
                    cartão. Antes abria só com o convite para criar conta. */}
                <Link
                  href={`/pedidos/${orderId}?pago=1`}
                  replace
                  className="border w-full rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
                >
                  Acompanhar o pedido
                </Link>
              </div>
            )}

            {/* ── EXPIRADO ── */}
            {!confirmed && (expired || failed) && (
              <div className="flex w-full animate-fade-in flex-col items-center gap-4 py-4 text-center">
                <div className="border border-mist flex h-16 w-16 items-center justify-center rounded-full bg-warm">
                  <svg
                    aria-hidden="true"
                    width="26"
                    height="26"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    className="text-clay"
                  >
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 3" />
                  </svg>
                </div>
                <div>
                  <h3 className="mb-1 text-base font-semibold text-ink">
                    {failed ? 'Pedido cancelado' : 'Código PIX expirado'}
                  </h3>
                  <p className="max-w-[30ch] text-sm leading-relaxed text-faint">
                    {refunded
                      ? 'O pedido foi cancelado e o valor pago volta para você pelo mesmo meio de pagamento. Os detalhes estão no e-mail.'
                      : failed
                        ? 'O pagamento não foi identificado e o pedido foi cancelado.'
                        : 'O tempo para pagamento esgotou. Gere um novo código para pagar o mesmo pedido.'}
                  </p>
                </div>
                {!failed && (
                  <button
                    type="button"
                    onClick={regenerate}
                    disabled={regenerating}
                    className="btn-clay px-6 py-3 text-xs font-semibold tracking-wide"
                  >
                    <BusyLabel busy={regenerating} idle="Gerar novo PIX" busyText="Gerando…" />
                  </button>
                )}
                {regenError && (
                  <p role="alert" className="text-xs text-red-600">
                    {regenError}
                  </p>
                )}
              </div>
            )}

            {/* ── PENDENTE ── */}
            {!confirmed && !expired && !failed && (
              <PixPayBlock qrCode={qrCode} copyPaste={copyPaste} expiresAt={expiresAt} orderId={orderId} />
            )}
          </div>
        </div>

        {/* ── Footer ── */}
        {/* Pago: sem o "Ver pedido" aqui, que repetia o "Acompanhar o pedido"
            logo acima e levava ao mesmo lugar. */}
        {!confirmed && (
          <div className="border-mist flex shrink-0 items-center justify-between gap-3 border-t px-6 py-4">
            <button
              type="button"
              onClick={requestClose}
              className="relative text-sm font-medium text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-ink"
            >
              {failed ? 'Fechar' : 'Pagar depois'}
            </button>
            {!expired && !failed && (
              <p className="flex items-center gap-1.5 text-xs text-faint">
                <IconLock size={11} strokeWidth={2} strokeLinejoin="miter" />
                Conexão segura
              </p>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Arrastar o bottom sheet para baixo (celular): o painel segue o dedo e,
 * passando de 90px, fecha. Menos que isso, volta para o lugar.
 */
function useSheetDrag(panelRef: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const start = useRef<{ y: number; id: number } | null>(null);
  const dy = useRef(0);
  const set = (y: number, animate: boolean) => {
    const el = panelRef.current;
    if (!el) return;
    el.style.transition = animate ? '' : 'none';
    el.style.transform = y > 0 ? `translateY(${y}px)` : '';
  };
  const end = () => {
    if (!start.current) return;
    start.current = null;
    const moved = dy.current;
    dy.current = 0;
    set(0, true);
    if (moved > 90) onClose();
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' || window.matchMedia('(min-width: 640px)').matches) return;
      start.current = { y: e.clientY, id: e.pointerId };
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!start.current || start.current.id !== e.pointerId) return;
      dy.current = Math.max(0, e.clientY - start.current.y);
      if (dy.current > 6 && !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }
      set(dy.current, false);
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}
