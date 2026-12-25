'use client';

import { useEffect, useRef, useState } from 'react';

import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconCheckDraw } from '@/components/ui/Icon';
import { SwapText } from '@/components/ui/SwapText';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { copyText } from '@/lib/shared/clipboard';
import { vibrate } from '@/lib/shared/haptics';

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
    <IconCheckDraw size={14} strokeWidth={3} strokeLinejoin="miter" />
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
          {/* Ponto parado: o relógio e a barra ao lado já mostram que a
              tela está viva. O anel que pulsava sem parar só distraía
              quem estava copiando o código. */}
          <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-clay" />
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
        className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold transition-[background-color,scale] duration-150 active:scale-[0.98] sm:hidden ${copied ? 'bg-emerald-600 text-white' : 'bg-ink text-paper'}`}
      >
        {copyIcon}
        {/* Troca no lugar, com a largura do texto maior: o botão não pula. */}
        <SwapText
          show={copied ? 'Código copiado' : 'Copiar código PIX'}
          options={['Copiar código PIX', 'Código copiado']}
        />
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
            className={`hidden shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition-[background-color,scale] duration-150 active:scale-[0.97] sm:inline-flex ${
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

export function useCountdown(expiresAt?: string) {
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
