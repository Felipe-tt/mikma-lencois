import Link from 'next/link';

import { PixPayBlock, PaidCheck } from '@/components/checkout/PixPayBlock';
import { GoogleReviewsOptIn } from '@/components/order/GoogleReviewsOptIn';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { setReturnTo } from '@/lib/auth/returnTo';
import { LATE_PAYMENT_TEXT, latePaymentWaiting } from '@/lib/orders/latePayment';
import { findPendingPayments } from '@/lib/orders/pendingPayment';
import { formatCurrency } from '@/lib/utils/format';

import type { CustomerOrderModel } from './orderModel';

/** Análise que passou disso provavelmente não tem resposta vindo. */
const SLOW_MS = 10 * 60_000;

// PIX vencido ou pendente, convite para criar a conta e pagamento recém-confirmado.
export function PaymentNotices({ f }: { f: CustomerOrderModel }) {
  const {
    orderId,
    user,
    isGuest,
    logout,
    router,
    order,
    justPaid,
    christmas,
    pixLoading,
    pixError,
    generatePix,
    pixExpiresIso,
    pixExpired,
    now,
  } = f;
  const late = latePaymentWaiting(order.payment);
  return (
    <>
      {/* ── PIX expirado: gerar outro sem refazer o pedido ───────── */}
      {late && order.status !== 'cancelled' && (
        <div
          role="status"
          className="border mb-8 rounded-2xl border-amber-200 bg-amber-50/50 p-6 text-center text-sm leading-relaxed text-ink"
        >
          {LATE_PAYMENT_TEXT}
        </div>
      )}
      {!late &&
        order.payment.method === 'pix' &&
        (order.status === 'payment_expired' ||
          (order.status === 'pending_payment' && (!order.payment.pixCopyPaste || pixExpired))) && (
          <div className="border mb-8 flex flex-col items-center gap-3 rounded-2xl border-amber-200 bg-amber-50/50 p-6 text-center">
            <p className="text-sm font-semibold text-ink">
              {order.status === 'payment_expired' || pixExpired
                ? 'O PIX deste pedido expirou'
                : 'Pague para confirmar o pedido'}
            </p>
            <p className="text-xs text-mid">
              Total: <span className="font-bold text-ink">{formatCurrency(order.totalCents)}</span>
            </p>
            <button
              type="button"
              onClick={generatePix}
              disabled={pixLoading}
              className="btn-clay min-h-11 px-6 py-3 text-xs font-semibold tracking-wide"
            >
              <BusyLabel busy={pixLoading} idle="Gerar novo PIX" busyText="Gerando…" />
            </button>
            {pixError && (
              <p role="alert" className="text-xs text-red-600">
                {pixError}
              </p>
            )}
          </div>
        )}

      {/* ── PIX pendente: mesmo bloco do modal (tempo, copiar e QR) ── */}
      {/* ── Acabou de pagar (com a página aberta) ── */}
      {justPaid && (
        <GoogleReviewsOptIn
          orderId={order.id}
          email={order.customerEmail || user?.email}
          estimatedDays={order.delivery?.estimatedDays}
        />
      )}
      {justPaid && (
        <div
          role="status"
          className="border mb-8 flex animate-fade-in flex-col items-center gap-5 rounded-3xl border-emerald-200 bg-emerald-50/60 px-6 py-7 text-center sm:flex-row sm:text-left dark:border-emerald-500/30 dark:bg-emerald-500/[0.07]"
        >
          <PaidCheck size={72} />
          <div>
            <p className="font-display text-[1.4rem] leading-tight text-ink">Pagamento confirmado!</p>
            {christmas && <p className="mt-1 text-sm font-medium text-ink">Feliz Natal da família Mikma!</p>}
            <p className="mt-1 max-w-[42ch] text-sm text-mid">
              {order.payment.method === 'pix' ? 'Recebemos o seu PIX.' : 'Cartão aprovado.'} Já vamos separar o pedido e
              você recebe um e-mail a cada etapa.
            </p>
          </div>
        </div>
      )}

      {order.status === 'pending_payment' &&
        order.payment.method === 'pix' &&
        order.payment.pixCopyPaste &&
        !pixExpired && (
          <div className="border border-mist bg-paper mb-8 rounded-3xl p-5 sm:p-7">
            <div className="mx-auto max-w-md">
              <div className="mb-5 flex items-baseline justify-between gap-3">
                <p className="font-display text-[1.3rem] leading-tight text-ink">Pague com PIX</p>
                <p className="font-display tabular-nums text-[1.2rem] text-ink">{formatCurrency(order.totalCents)}</p>
              </div>
              <PixPayBlock
                qrCode={order.payment.pixQrCode ?? ''}
                copyPaste={order.payment.pixCopyPaste}
                expiresAt={pixExpiresIso}
                orderId={order.id}
              />
            </div>
          </div>
        )}
      {/* Cartão ainda sem resposta: antes a página só dizia "Aguardando
            pagamento", sem explicar se a compra tinha passado nem o que fazer.
            Página de pagamento aberta e não concluída: o link para voltar a ela. */}
      {order.status === 'pending_payment' &&
        order.payment.method === 'card' &&
        (() => {
          const open = findPendingPayments([order]).card;
          const slow = !!now && now - new Date(order.createdAt).getTime() > SLOW_MS;
          return (
            <div
              role="status"
              className="border border-mist mb-8 flex flex-col gap-3 rounded-2xl bg-warm/50 px-5 py-4 sm:flex-row sm:items-center sm:gap-5 md:flex-col md:items-start lg:flex-row lg:items-center"
            >
              <p className="flex-1 text-[13.5px] leading-relaxed text-ink">
                {open ? (
                  <>
                    <strong className="font-semibold">Falta concluir o pagamento no cartão.</strong>{' '}
                    <span className="text-mid">Nada foi cobrado ainda.</span>
                  </>
                ) : slow ? (
                  <>
                    <strong className="font-semibold">O banco ainda não respondeu.</strong>{' '}
                    <span className="text-mid">
                      Se preferir não esperar, cancele em{' '}
                      <Link href="/conta/pedidos" className="underline underline-offset-2">
                        Meus pedidos
                      </Link>{' '}
                      e compre de outro jeito. Se o valor aparecer no cartão, fale com a loja.
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="font-semibold">O banco está conferindo o pagamento.</strong>{' '}
                    <span className="text-mid">
                      Esta página muda sozinha quando ele responder. Não precisa pagar de novo. Para pagar de outro
                      jeito, cancele antes em{' '}
                      <Link href="/conta/pedidos" className="underline underline-offset-2">
                        Meus pedidos
                      </Link>
                      .
                    </span>
                  </>
                )}
              </p>
              {open && (
                <a href={open.checkoutUrl} className="btn-primary shrink-0">
                  Concluir pagamento
                </a>
              )}
            </div>
          );
        })()}

      {/* Convidado: convite para criar a conta e ver os pedidos de qualquer
            aparelho. Ao entrar, os pedidos deste aparelho vão para a conta.
            Depois da confirmação e do PIX a pagar: antes vinha em cima deles e
            era a primeira coisa vista logo depois de pagar. */}
      {isGuest && (
        <div className="border border-mist mb-8 flex flex-col gap-3 rounded-2xl bg-warm/50 px-5 py-4 sm:flex-row sm:items-center sm:gap-5 md:flex-col md:items-start lg:flex-row lg:items-center">
          <p className="flex-1 text-[13.5px] leading-relaxed text-ink">
            <strong className="font-semibold">Acompanhe de qualquer lugar.</strong>{' '}
            <span className="text-mid">Crie sua conta com o mesmo e-mail e este pedido passa a aparecer nela.</span>
          </p>
          <div className="flex shrink-0 items-center gap-4">
            <Link href="/cadastro" onClick={() => setReturnTo(`/pedidos/${orderId}`)} className="btn-outline">
              Criar conta
            </Link>
            <button
              type="button"
              onClick={() => {
                void logout().then(() => router.push('/'));
              }}
              className="inline-flex min-h-11 items-center text-[12.5px] text-mid underline decoration-mist-d underline-offset-4 hover:text-ink"
            >
              Não é você? Sair
            </button>
          </div>
        </div>
      )}
    </>
  );
}
