'use client';
import { doc, onSnapshot } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { SwapText } from '@/components/ui/SwapText';
import { trackPurchase } from '@/lib/content/analytics';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { useFlash } from '@/lib/hooks/useFlash';
import { useOverlay, OVERLAY_EXIT_MS } from '@/lib/hooks/useOverlay';
import { requestNewPix } from '@/lib/orders/requestNewPix';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { copyText } from '@/lib/shared/clipboard';
import { vibrate } from '@/lib/shared/haptics';
import { formatCurrency } from '@/lib/utils/format';

interface Props {
  qrCode: string;
  copyPaste: string;
  totalCents: number;
  orderId: string;
  expiresAt?: string;
  onClose: () => void;
}

function useCountdown(expiresAt?: string) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!expiresAt) return;
    const target = new Date(expiresAt).getTime();
    if (Number.isNaN(target)) return;
    const tick = () => setSecondsLeft(Math.max(0, Math.round((target - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);
  return secondsLeft;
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
  useEffect(() => {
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
              <p className="mb-1 text-[10px] font-bold tracking-[0.2em] text-faint uppercase">
                Pedido #{orderId.slice(-8).toUpperCase()}
              </p>
              <h2 id="pix-modal-title" className="font-display text-2xl leading-tight font-normal text-ink">
                {confirmed ? 'Pagamento confirmado' : 'Pague com PIX'}
              </h2>
            </div>
            <div className="shrink-0 text-right">
              <p className="mb-0.5 text-[10px] tracking-wide text-faint uppercase">Total</p>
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
                    Seu pedido foi confirmado e já está sendo preparado.
                  </p>
                </div>
                <Link
                  href={`/pedidos/${orderId}`}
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
        <div className="border-mist flex shrink-0 items-center justify-between gap-3 border-t px-6 py-4">
          <button
            type="button"
            onClick={requestClose}
            className="relative text-sm font-medium text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-ink"
          >
            {confirmed ? 'Ver pedido' : 'Pagar depois'}
          </button>
          {!confirmed && !expired && !failed && (
            <p className="flex items-center gap-1.5 text-xs text-faint">
              <svg
                aria-hidden="true"
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0110 0v4" />
              </svg>
              Conexão segura
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Bloco de pagamento PIX (tempo, copia e cola, QR e passos). Usado no modal
 * do checkout e na página do pedido, que antes tinha uma versão sem tempo
 * nem instruções. No celular o "Copiar código" vem primeiro: quem paga no
 * próprio telefone não tem como escanear o QR da tela.
 */
/**
 * Pergunta à AbacatePay (via /api/orders/[id]/check-payment) se o PIX já foi
 * pago, enquanto o código está na tela: se o webhook atrasar, a confirmação
 * aparece mesmo assim. A tela muda sozinha pelo onSnapshot do pedido.
 */
function usePixStatusPolling(orderId: string | undefined) {
  const [checking, setChecking] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  async function check(manual: boolean) {
    if (!orderId || !auth.currentUser) return;
    if (manual) {
      setChecking(true);
      setHint(null);
    }
    try {
      const { data } = await callApi<{ status: string }>(`/api/orders/${orderId}/check-payment`, { method: 'POST' });
      if (manual && data.status !== 'paid') {
        setHint(
          data.status === 'expired'
            ? 'Este PIX venceu. Gere um novo código para pagar.'
            : 'Ainda não recebemos o pagamento. Depois de pagar, pode levar alguns segundos.',
        );
      }
    } catch {
      if (manual) setHint('Não deu para consultar agora. Tente de novo em instantes.');
    } finally {
      if (manual) setChecking(false);
    }
  }

  useEffect(() => {
    if (!orderId) return;
    const started = Date.now();
    let busy = false;
    const tick = async () => {
      // Para depois de 20 min ou com a aba escondida (volta ao focar).
      if (busy || document.visibilityState !== 'visible' || Date.now() - started > 20 * 60_000) return;
      busy = true;
      await check(false);
      busy = false;
    };
    const id = setInterval(tick, 6000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  return { checking, hint, checkNow: () => check(true) };
}

/** Check animado de pagamento confirmado (também usado na página do pedido). */
export function PaidCheck({ size = 80 }: { size?: number }) {
  // Toque curto no celular quando confirma (ignorado onde não existe).
  useEffect(() => {
    vibrate(40);
  }, []);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <span aria-hidden="true" className="paid-ring absolute inset-0 rounded-full bg-emerald-400/40" />
      <span className="paid-pop relative flex h-full w-full items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15">
        <svg
          width={size * 0.45}
          height={size * 0.45}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-emerald-600 dark:text-emerald-400"
          aria-hidden="true"
        >
          <polyline className="paid-check" points="20 6 9 17 4 12" />
        </svg>
      </span>
    </span>
  );
}

export function PixPayBlock({
  qrCode,
  copyPaste,
  expiresAt,
  orderId,
}: {
  qrCode: string;
  copyPaste: string;
  expiresAt?: string;
  orderId?: string;
}) {
  const { checking, hint, checkNow } = usePixStatusPolling(orderId);
  const [copied, flashCopied] = useFlash(2500);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyInputRef = useRef<HTMLInputElement>(null);
  const secondsLeft = useCountdown(expiresAt);
  // Duração total do PIX (o maior valor visto; um PIX novo reinicia) para a
  // barra de tempo.
  const [totalSecs, setTotalSecs] = useState<number | null>(null);
  if (secondsLeft !== null && (totalSecs === null || secondsLeft > totalSecs)) setTotalSecs(secondsLeft);
  const fraction = secondsLeft !== null && totalSecs ? secondsLeft / totalSecs : null;
  const [justCopied, setJustCopied] = useState(false);

  async function copy() {
    const ok = await copyText(copyPaste);
    if (!ok) {
      // Sem permissão de copiar (comum dentro do Instagram/WhatsApp):
      // seleciona o código pro cliente copiar segurando o dedo.
      setCopyFailed(true);
      copyInputRef.current?.focus();
      copyInputRef.current?.select();
      return;
    }
    setCopyFailed(false);
    // Toque curto confirma a cópia no celular (o botão muda de cor junto).
    vibrate(15);
    flashCopied();
    setJustCopied(true);
  }

  const timeLabel =
    secondsLeft === null
      ? null
      : `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const urgency = secondsLeft !== null && secondsLeft < 120 && secondsLeft > 0;

  const copyIcon = copied ? (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ) : (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M5 15V5a2 2 0 012-2h10" />
    </svg>
  );

  return (
    <div className="flex w-full flex-col items-center gap-5">
      {/* Status + tempo */}
      <div
        className={`border flex w-full items-center justify-between rounded-2xl px-4 py-3 ${urgency ? 'border-amber-200 bg-amber-50' : 'border-mist bg-warm/40'}`}
      >
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-clay opacity-50" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-clay" />
          </span>
          <span className="text-xs font-semibold text-mid">Aguardando pagamento</span>
        </div>
        {timeLabel && (
          <span
            className={`tabular-nums font-mono text-xs font-bold ${urgency ? 'text-amber-700' : 'text-faint'}`}
            aria-label={`Expira em ${timeLabel}`}
          >
            {timeLabel}
          </span>
        )}
      </div>
      {/* Barra do tempo que resta: esvazia até o PIX vencer. */}
      {fraction !== null && (
        <div aria-hidden="true" className="-mt-3 h-1 w-full overflow-hidden rounded-full bg-mist/70">
          {/* Encolhe com transform (não com width): fica no compositor, sem
              recalcular o layout a cada segundo. */}
          <div
            className={`h-full origin-left rounded-full transition-[transform,background-color] duration-1000 ease-linear ${urgency ? 'bg-amber-500' : 'bg-clay'}`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, fraction))})` }}
          />
        </div>
      )}

      {/* Celular: copiar primeiro, botão grande */}
      <button
        type="button"
        onClick={copy}
        className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-[background-color,transform] duration-150 active:scale-[0.98] sm:hidden ${copied ? 'bg-emerald-600 text-white' : 'bg-ink text-paper'}`}
      >
        {copyIcon}
        {copied ? 'Código copiado' : 'Copiar código PIX'}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? 'Código PIX copiado' : ''}
      </span>
      {/* Próximo passo logo depois de copiar (no celular é o que falta). */}
      {justCopied && (
        <div className="border -mt-2 w-full animate-toast-in rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] leading-relaxed text-emerald-800 sm:hidden dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <strong className="font-semibold">Código copiado.</strong> Agora abra o app do seu banco, vá em{' '}
          <strong className="font-semibold">Pix › Pix Copia e Cola</strong> e cole. Ao pagar, esta tela confirma
          sozinha.
        </div>
      )}

      {/* QR */}
      <div className="flex flex-col items-center gap-3">
        {/* Fundo branco também no modo escuro: o QR é preto (às vezes com
            fundo transparente) e some num fundo escuro. */}
        <div className="border-mist bg-white rounded-2xl border-2 p-3">
          {qrCode ? (
            <img src={qrCode} alt="QR Code PIX" className="block h-40 w-40 sm:h-44 sm:w-44" width={176} height={176} />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-warm">
              <span className="px-4 text-center text-xs text-faint">QR Code indisponível</span>
            </div>
          )}
        </div>
        <p className="max-w-[28ch] text-center text-xs leading-relaxed text-faint">
          <span className="sm:hidden">Pagando por outro aparelho? Escaneie o QR no app do banco.</span>
          <span className="hidden sm:inline">Abra o app do seu banco, escolha Pix e escaneie o código</span>
        </p>
      </div>

      {/* Copia e cola (desktop; no celular serve de alternativa pra copiar na mão) */}
      <div className="flex w-full flex-col gap-2">
        <div className="border border-mist flex items-center gap-1 overflow-hidden rounded-full bg-warm/40 p-1">
          <input
            ref={copyInputRef}
            readOnly
            value={copyPaste}
            onFocus={e => e.currentTarget.select()}
            className="min-w-0 flex-1 truncate bg-transparent py-2 pr-1 pl-3 font-mono text-[11px] text-ink focus:outline-none"
            aria-label="Código PIX copia e cola"
          />
          <button
            type="button"
            onClick={copy}
            className={`hidden shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold tracking-[0.08em] uppercase transition-[background-color,transform] duration-150 active:scale-[0.97] sm:inline-flex ${
              copied ? 'bg-emerald-600 text-white' : 'bg-ink text-paper hover:bg-clay'
            }`}
          >
            {copyIcon}
            <SwapText show={copied ? 'Copiado' : 'Copiar'} options={['Copiar', 'Copiado']} />
          </button>
        </div>
        {copyFailed && (
          <p role="status" className="text-[11px] text-amber-700">
            Seu navegador não deixou copiar. O código está selecionado: toque e segure para copiar.
          </p>
        )}
      </div>

      {/* Aviso */}
      <div className="w-full border-l-2 border-clay/40 py-1 pl-3">
        <p className="text-xs leading-relaxed text-mid">
          Após pagar, a confirmação é <strong className="text-ink">automática e imediata</strong>. Não é necessário
          enviar comprovante.
        </p>
      </div>

      {/* Passos */}
      <ol className="flex w-full flex-col gap-2.5">
        {[
          'Abra o app do seu banco',
          'Escolha a opção PIX',
          'Cole o código (ou escaneie o QR)',
          'Confirme o valor e finalize',
        ].map((text, i) => (
          <li key={text} className="flex items-center gap-3 text-xs text-mid">
            <span className="border border-mist flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-warm text-[10px] font-bold text-faint">
              {i + 1}
            </span>
            {text}
          </li>
        ))}
      </ol>

      {/* Já pagou e a tela não mudou: consulta na hora. */}
      {orderId && (
        <div className="flex w-full flex-col items-center gap-2">
          <button
            type="button"
            onClick={checkNow}
            disabled={checking}
            className="border border-mist inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-[13px] font-medium text-ink transition-colors hover:bg-warm disabled:opacity-60"
          >
            {/* spinner-dark: o claro sumia neste botão de fundo claro. */}
            <BusyLabel busy={checking} idle="Já paguei" busyText="Consultando…" spinner="dark" />
          </button>
          {hint && (
            <p role="status" className="max-w-[32ch] text-center text-xs text-mid">
              {hint}
            </p>
          )}
        </div>
      )}
    </div>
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
