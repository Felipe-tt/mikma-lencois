import { UberDeliveryProof, UberRefunds } from '@/components/tracking/UberDeliveryProof';
import { UberReturnCard, UberCostCard, UberRefundRequest } from '@/components/tracking/UberPanelCards';
import { UberTracking } from '@/components/tracking/UberTracking';
import { IconTruck } from '@/components/ui/Icon';
import { SwapText } from '@/components/ui/SwapText';
import { toAddress, streetLine } from '@/lib/shipping/address';
import { isCorreios } from '@/lib/shipping/carriers';

import type { OrderPageModel } from './orderModel';

// Entrega da Uber, pedido a caminho e esperando pagamento.
export function ShippedActions({ f }: { f: OrderPageModel }) {
  const {
    user,

    order,
    updating,
    copied,
    cancellingDelivery,
    cancelDeliveryError,
    copy,
    advanceStatus,
    fixTrackingCode,
    cancelDelivery,
  } = f;
  return (
    <>
      {/* Entrega Uber concluída: foto e assinatura guardadas; reembolsos da Uber. */}
      {order.delivery?.carrier === 'uber_direct' &&
        (!!order.delivery.proof || !!order.delivery.uberRefunds?.length) && (
          <div className="flex flex-col gap-3">
            {order.status === 'delivered' && (
              <UberDeliveryProof orderId={order.id} delivery={order.delivery} audience="loja" />
            )}
            <UberRefunds delivery={order.delivery} />
          </div>
        )}

      {/* Uber: volta do pacote, custo final e pedido de reembolso. Ficam
            depois da volta também, quando a corrida já saiu do pedido. */}
      {(order.delivery?.carrier === 'uber_direct' ||
        !!order.delivery?.uberReturn ||
        !!order.delivery?.uberRefundRequests?.length ||
        !!order.delivery?.uberCanceledRides?.length) && (
        <div className="flex flex-col gap-3 empty:hidden">
          <UberReturnCard delivery={order.delivery} />
          <UberCostCard delivery={order.delivery} />
          {(order.status === 'delivered' ||
            !!order.delivery.uberReturn ||
            !!order.delivery.uberRefundRequests?.length ||
            !!order.delivery.uberCanceledRides?.length) && (
            <UberRefundRequest
              orderId={order.id}
              delivery={order.delivery}
              items={order.items}
              totalCents={order.totalCents}
              user={user}
            />
          )}
        </div>
      )}

      {order.status === 'shipped' && (
        <div className="border border-mist flex animate-fade-in flex-col gap-3 rounded-xl px-5 py-4">
          <div>
            <p className="flex items-center gap-1.5 text-[15px] font-bold text-ink">
              <IconTruck size={15} className="text-clay" /> Pedido a caminho
            </p>
            <p className="mt-1 text-[15px] leading-relaxed text-mid sm:text-[13px]">
              {order.delivery?.carrier && isCorreios(order.delivery.carrier)
                ? 'Agora é com os Correios. Quando entregarem, o pedido fica como Entregue sozinho.'
                : order.delivery?.carrier === 'uber_direct'
                  ? 'O motoboy está levando. Acompanhe abaixo.'
                  : 'Quando o cliente receber, toque em Confirmar entrega.'}
            </p>
          </div>

          {/* ── Uber Direct: entregador em tempo real ─────────────────── */}
          {order.delivery?.carrier === 'uber_direct' && (
            <UberTracking
              delivery={order.delivery}
              audience="loja"
              addressLabel={(() => {
                const a = toAddress(order.address);
                return a ? streetLine(a) || undefined : undefined;
              })()}
            />
          )}

          {/* Código de rastreio (Correios / Jadlog) */}
          {order.delivery?.trackingCode && (
            // No celular o código fica numa linha e os botões embaixo: lado a lado, "Código de rastreio" quebrava ao meio.
            <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-warm px-3 pt-2.5 pb-1 sm:pb-2.5">
              <div className="shrink-0">
                <p className="mb-0.5 text-[15px] text-mid sm:text-[13px]">Código de rastreio</p>
                <p className="font-mono text-[15px] font-bold text-ink">{order.delivery.trackingCode}</p>
              </div>
              <div className="-ml-2.5 flex items-center gap-1 sm:ml-0">
                <button
                  onClick={fixTrackingCode}
                  className="min-h-12 rounded-lg px-2.5 text-[15px] font-semibold text-mid transition-colors hover:text-ink sm:text-[14px]"
                >
                  Corrigir
                </button>
                <button
                  onClick={() => copy(order.delivery!.trackingCode!, 'tracking')}
                  className="min-h-12 rounded-lg px-2.5 text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[14px]"
                >
                  <SwapText show={copied === 'tracking' ? 'Copiado!' : 'Copiar'} options={['Copiar', 'Copiado!']} />
                </button>
              </div>
            </div>
          )}
          {order.delivery?.trackingUrl && order.delivery?.carrier !== 'uber_direct' && (
            <a
              href={order.delivery.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center text-[15px] font-semibold text-clay hover:underline sm:text-[14px]"
            >
              Ver onde o pacote está
            </a>
          )}
          {order.delivery?.labelUrl && (
            <a
              href={order.delivery.labelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="border border-mist flex min-h-12 w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[15px] font-semibold text-mid transition-colors hover:bg-warm sm:text-[14px]"
            >
              Reimprimir etiqueta
            </a>
          )}
          {/* Correios fecha sozinho pelo rastreio: o botão fica de reserva, sem chamar atenção. */}
          <button
            onClick={advanceStatus}
            disabled={updating}
            aria-busy={updating || undefined}
            className={`min-h-12 w-full rounded-xl py-3 text-[15px] font-bold transition-[background-color,transform] duration-150 active:scale-[0.98] disabled:opacity-50 ${
              order.delivery?.carrier && isCorreios(order.delivery.carrier)
                ? 'border border-mist bg-paper text-ink hover:bg-warm'
                : 'bg-ink text-paper hover:bg-ink/80'
            }`}
          >
            {updating
              ? 'Salvando…'
              : order.delivery?.carrier && isCorreios(order.delivery.carrier)
                ? 'Já foi entregue? Confirmar entrega'
                : 'Confirmar entrega ao cliente'}
          </button>

          {/* Ação que desfaz o envio: longe do botão principal (antes um
                texto vermelho miúdo logo embaixo dele, fácil de tocar sem querer). */}
          <div className="border-mist mt-3 flex flex-col gap-2 border-t pt-4">
            {cancelDeliveryError && (
              <p
                role="alert"
                className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[13px]"
              >
                {cancelDeliveryError}
              </p>
            )}
            <p className="text-[15px] text-mid sm:text-[13px]">
              Deu algum problema com o envio? Cancele a entrega e o pedido volta para Separando.
            </p>
            <button
              onClick={cancelDelivery}
              disabled={cancellingDelivery}
              className="border min-h-12 w-full rounded-xl border-red-200 text-[15px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 sm:text-[14px] dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10"
            >
              {cancellingDelivery ? 'Cancelando…' : 'Cancelar entrega'}
            </button>
          </div>
        </div>
      )}

      {order.status === 'pending_payment' && (
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-5 py-4 dark:border-amber-500/40 dark:bg-amber-500/10">
          <p className="mb-1 text-[15px] font-bold text-ink">Esperando o cliente pagar</p>
          <p className="text-[15px] leading-relaxed text-mid sm:text-[13px]">
            Não separe ainda. Quando o pagamento cair, o pedido vai sozinho para a aba Para enviar e você recebe o
            aviso.
            {order.payment.method === 'pix' ? ' O PIX vence se o cliente não pagar a tempo.' : ''}
          </p>
        </div>
      )}
    </>
  );
}
