import Link from 'next/link';

import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { CancelCard } from '@/components/order/CancelCard';
import { ReturnRequestCard } from '@/components/order/ReturnRequestCard';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { IconArrowRight, IconArrowRightShort } from '@/components/ui/Icon';
import { useHiddenProducts } from '@/lib/hooks/useHiddenProducts';
import { nfeDocUrl } from '@/lib/nfe/links';
import { maskCep } from '@/lib/shared/masks';
import { carrierName } from '@/lib/shipping/carriers';
import { formatTs, formatTsDateTime } from '@/lib/utils/format';

import type { CustomerOrderModel } from './orderModel';
import { whatsLink } from './whatsLink';

// Lateral: troca, desistência, ajuda, entrega, endereço e pagamento.
export function OrderSidebar({ f }: { f: CustomerOrderModel }) {
  const {
    user,
    order,
    storeWa,
    googleReview,
    store,
    confirmingReceived,
    confirmReceivedError,
    setConfirmReceivedError,
    confirmReceived,
    carrier,
    trackCode,
    rastreioUrl,
    trackingOnTop,
  } = f;
  const hidden = useHiddenProducts(
    order.items.map(i => i.productId),
    order.status === 'delivered',
  );
  return (
    <>
      {/* Troca ou devolução pelo próprio pedido (prazo da política) */}
      {order.status === 'delivered' && user && <ReturnRequestCard order={order} user={user} />}

      {/* Pago e ainda não entregue: desistir pelo próprio site (CDC, art. 49) */}
      {['paid', 'preparing', 'shipped'].includes(order.status) && order.payment.refundStatus !== 'done' && user && (
        <CancelCard order={order} />
      )}

      {/* Ajuda com o pedido: avaliar, trocar, falar com a loja */}
      {(() => {
        // Sem compra em andamento (a pagar, vencido ou cancelado) só cabe
        // falar com a loja. O cancelado à espera do dinheiro ficava sem nada.
        const active = ['paid', 'preparing', 'shipped', 'delivered'].includes(order.status);
        const awaitingRefund =
          order.status === 'cancelled' &&
          (!!order.payment.paidAt || !!order.payment.lateCaptureTxId) &&
          order.payment.refundStatus !== 'done';
        const waHref = whatsLink(storeWa, order.id, id =>
          awaitingRefund
            ? `Olá! O pedido #${id} foi cancelado e quero saber do reembolso.`
            : `Olá! Preciso de ajuda com o pedido #${id}.`,
        );
        if (!active && !waHref) return null;
        const row =
          'group flex items-center justify-between rounded-xl px-3 py-3 -mx-3 text-[13.5px] text-ink hover:bg-warm transition-colors';
        const arrow = (
          <IconArrowRightShort
            size={14}
            strokeLinejoin="miter"
            className="text-faint transition-transform duration-200 group-hover:translate-x-0.5"
          />
        );
        return (
          <section className="border border-mist rounded-2xl p-5">
            <h2 className="font-display mb-3 text-[1.15rem] leading-tight font-normal text-ink">
              Ajuda com este pedido
            </h2>
            <ul className="flex flex-col gap-0.5">
              {/* Um link por produto (antes só o primeiro: com dois produtos,
                    o segundo não tinha onde ser avaliado por aqui). */}
              {order.status === 'delivered' &&
                (() => {
                  const products = order.items.filter(
                    (it, i, all) => !hidden.has(it.productId) && all.findIndex(o => o.productId === it.productId) === i,
                  );
                  return products.map(it => (
                    <li key={it.productId}>
                      <Link href={`/produtos/${it.productId}#avaliar`} className={row}>
                        <span className="min-w-0 truncate">
                          {products.length === 1 ? 'Avaliar o produto' : `Avaliar ${it.productName}`}
                        </span>
                        {arrow}
                      </Link>
                    </li>
                  ));
                })()}
              {order.status === 'delivered' && googleReview && (
                <li>
                  <a href={googleReview} target="_blank" rel="noopener noreferrer" className={row}>
                    Avaliar a loja no Google{arrow}
                  </a>
                </li>
              )}
              {waHref && (
                <li>
                  <a href={waHref} target="_blank" rel="noopener noreferrer" className={row}>
                    Falar com a loja no WhatsApp{arrow}
                  </a>
                </li>
              )}
              {active && (
                <li>
                  <Link href="/trocas-e-devolucoes" className={row}>
                    Política de trocas{arrow}
                  </Link>
                </li>
              )}
            </ul>
          </section>
        );
      })()}

      {/* Entrega, endereço e pagamento num cartão só, um bloco embaixo do
          outro (antes eram três cartões para uma ou duas linhas cada). */}
      <div className="border border-mist divide-y divide-mist rounded-2xl px-5">
        {/* Entrega */}
        {carrier && carrier !== 'pickup' && (
          <section className="py-5">
            <h2 className="mb-1 font-sans text-[13px] font-normal text-faint">Entrega</h2>
            <p className="text-sm font-medium text-ink">{carrierName(carrier)}</p>
            {order.delivery?.dispatchedAt && (
              <p className="mt-1 text-xs text-faint">Despachado em {formatTs(order.delivery.dispatchedAt)}</p>
            )}
            {trackCode && !trackingOnTop && (
              <div className="border-mist mt-3 border-t pt-3">
                <p className="mb-1 text-xs text-faint">Código de rastreio</p>
                <p className="font-mono text-sm font-bold text-ink">{trackCode}</p>
                {rastreioUrl && (
                  <a
                    href={rastreioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group mt-1 flex min-h-11 items-center gap-1.5 text-[12px] font-semibold text-clay transition-colors hover:text-clay-d"
                  >
                    Rastrear
                    <span className="sr-only">(abre em outra aba)</span>
                    <IconArrowRight
                      size={11}
                      strokeWidth={2.5}
                      className="transition-transform duration-150 group-hover:translate-x-0.5"
                    />
                  </a>
                )}
              </div>
            )}
            {order.status === 'shipped' && !trackingOnTop && (
              <div className="border-mist mt-3 border-t pt-3">
                <button
                  onClick={confirmReceived}
                  disabled={confirmingReceived}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-bold text-paper transition-[background-color,scale] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-60"
                >
                  <BusyLabel busy={confirmingReceived} idle="Já recebi meu pedido" busyText="Confirmando…" />
                </button>
                <p className="mt-2 text-[11px] leading-relaxed text-faint">
                  Confirme aqui se o pedido já chegou, mesmo antes da transportadora atualizar o status sozinha.
                </p>
                {confirmReceivedError && (
                  <p role="alert" className="mt-2 text-[12px] text-red-600">
                    {confirmReceivedError}{' '}
                    <SessionExpiredLogin
                      message={confirmReceivedError}
                      onDone={() => setConfirmReceivedError(null)}
                      className="text-red-700"
                    />
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {/* Retirada: onde e quando buscar (antes mostrava o endereço do
                próprio cliente, que não serve para nada aqui). */}
        {carrier === 'pickup' && (
          <section className="py-5">
            <h2 className="mb-1 font-sans text-[13px] font-normal text-faint">Onde retirar</h2>
            {store?.address ? (
              <>
                <address className="text-sm leading-relaxed text-ink not-italic">
                  {store.address}
                  <br />
                  <span className="text-mid">{store.city}</span>
                </address>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.address}, ${store.city}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-clay transition-colors hover:text-clay-d"
                >
                  Abrir no mapa
                </a>
              </>
            ) : (
              <p className="text-sm text-ink">Retirada na loja</p>
            )}
            {store && store.hours.length > 0 && (
              <dl className="border-mist mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-xs">
                {store.hours.map(h => (
                  <div key={h.label} className="contents">
                    <dt className="text-faint">{h.label}</dt>
                    <dd className="text-right text-mid">{h.text}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}

        {/* Endereço */}
        {carrier !== 'pickup' && (
          <section className="py-5">
            <h2 className="mb-1 font-sans text-[13px] font-normal text-faint">Endereço</h2>
            <address className="text-sm leading-relaxed text-mid not-italic">
              {order.address.street}, {order.address.number}
              {order.address.complement && ` · ${order.address.complement}`}
              <br />
              {order.address.neighborhood}, {order.address.city} · {order.address.state}
              <br />
              CEP {maskCep(order.address.cep)}
            </address>
          </section>
        )}

        {/* Pagamento */}
        <section className="py-5">
          <h2 className="mb-1 font-sans text-[13px] font-normal text-faint">Pagamento</h2>
          <p className="text-sm text-ink">
            {order.payment.method === 'pix'
              ? 'PIX'
              : `Cartão de crédito${order.payment.cardLastFour ? ` final ${order.payment.cardLastFour}` : ''}${order.payment.installments > 1 ? ` · ${order.payment.installments}x` : ' · à vista'}`}
          </p>
          {order.payment.paidAt && (
            <p className="mt-1 text-xs text-faint">Confirmado em {formatTsDateTime(order.payment.paidAt)}</p>
          )}
          {order.nfe?.status === 'autorizada' && nfeDocUrl(order.id, order.nfe, 'danfe') && (
            <a
              href={nfeDocUrl(order.id, order.nfe, 'danfe')!}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-clay transition-colors hover:text-clay-d"
            >
              Nota fiscal nº {order.nfe.numero} (PDF)
            </a>
          )}
          {/* O XML é a nota de verdade (o PDF é só a representação): a loja
                  precisa deixar o cliente baixar (Ajuste SINIEF 07/05). */}
          {order.nfe?.status === 'autorizada' && nfeDocUrl(order.id, order.nfe, 'xml') && (
            <a
              href={nfeDocUrl(order.id, order.nfe, 'xml')!}
              download
              className="mt-2 ml-4 inline-flex min-h-11 items-center text-sm font-semibold text-clay transition-colors hover:text-clay-d"
              aria-label={`Baixar o XML da nota fiscal nº ${order.nfe.numero}`}
            >
              XML
            </a>
          )}
        </section>
      </div>
    </>
  );
}
