import { SessionExpiredLogin } from '@/components/auth/SessionExpiredLogin';
import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { UberDeliveryProof } from '@/components/tracking/UberDeliveryProof';
import { UberTracking } from '@/components/tracking/UberTracking';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { toAddress, streetLine } from '@/lib/shipping/address';
import { carrierName } from '@/lib/shipping/carriers';

import { CopyCode } from './CopyCode';
import { deliveryEstimate } from './deliveryEstimate';
import type { CustomerOrderModel } from './orderModel';

// Rastreio: Correios e Jadlog pela linha do tempo, Uber pelo link em tempo real.
export function TrackingSection({ f }: { f: CustomerOrderModel }) {
  const {
    orderId,
    user,
    order,
    confirmingReceived,
    confirmReceivedError,
    setConfirmReceivedError,
    confirmReceived,
    carrier,
    trackCode,
    useCorreiosTracking,
    rastreioUrl,
    trackingOnTop,
    now,
  } = f;
  // Passou do dia: o aviso embaixo das etapas já fala disso.
  const eta = now === null ? null : deliveryEstimate(order, now);
  const naoVai = order.status === 'cancelled' || order.status === 'payment_expired';
  return (
    <>
      {/* Rastreio, Correios/Jadlog via TrackingTimeline, Uber Direct via link em tempo real */}
      {/* Cancelado sem envio não tem rastreio: o quadro só dizia isso. */}
      {carrier &&
        (trackCode || !naoVai) &&
        carrier !== 'pickup' &&
        carrier !== 'manual' &&
        carrier !== 'uber_direct' && (
          <section>
            <h2 className="font-display mb-3 text-[1.15rem] leading-tight font-normal text-ink">Rastreamento</h2>
            <div className="border border-mist rounded-2xl p-5">
              {trackingOnTop && (trackCode || order.status === 'shipped') && (
                <div className="border-mist mb-4 flex flex-col gap-3 border-b pb-4">
                  {trackCode && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="min-w-0">
                        <p className="text-xs text-faint">{carrierName(carrier)} · código de rastreio</p>
                        <p className="font-mono text-sm font-bold text-ink">{trackCode}</p>
                      </div>
                      <div className="flex items-center gap-2 sm:ml-auto">
                        <CopyCode code={trackCode} />
                        {rastreioUrl && (
                          <a
                            href={rastreioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="border inline-flex h-11 items-center gap-1.5 rounded-full border-mist-d px-4 text-[12.5px] font-medium text-ink transition-[border-color,background-color,scale] duration-150 hover:border-ink hover:bg-warm/60 active:scale-[0.97] sm:h-9 sm:px-3.5"
                          >
                            Rastrear
                            <span className="sr-only">(abre em outra aba)</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                  {order.status === 'shipped' && (
                    <div>
                      <button
                        onClick={confirmReceived}
                        disabled={confirmingReceived}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-6 text-[13px] font-bold text-paper transition-[background-color,scale] duration-150 hover:bg-ink/80 active:scale-[0.98] disabled:opacity-60 sm:w-auto"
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
                </div>
              )}
              {/* Antes do envio não há o que rastrear: buscava e mostrava
                "Envio ainda sem código" com "Tentar novamente", como erro. */}
              {trackCode || order.status === 'shipped' || order.status === 'delivered' ? (
                <TrackingTimeline
                  trackingCode={useCorreiosTracking ? trackCode : undefined}
                  orderId={useCorreiosTracking ? undefined : orderId}
                  carrierName={carrierName(carrier)}
                  entregue={order.status === 'delivered'}
                  previsao={eta && !eta.late ? eta.label : undefined}
                />
              ) : (
                <p className="text-[13px] leading-relaxed text-mid">
                  Assim que o pedido sair, você recebe o código de rastreio por e-mail e acompanha tudo por aqui.
                </p>
              )}
            </div>
          </section>
        )}

      {/* Uber Direct, bloco em tempo real com entregador e link de rastreio.
          Só depois que a loja despachou e a corrida existe: antes disso
          (PIX pendente, pago, separando) não há entregador para procurar. */}
      {carrier === 'uber_direct' && order.status === 'shipped' && !!order.delivery?.uberDirectDeliveryId && (
        <section>
          <h2 className="font-display mb-3 text-[1.15rem] leading-tight font-normal text-ink">Acompanhe a entrega</h2>
          <UberTracking
            delivery={order.delivery}
            audience="cliente"
            addressLabel={(() => {
              const a = toAddress(order.address);
              return a ? streetLine(a) || undefined : undefined;
            })()}
          />
        </section>
      )}

      {/* Foto da entrega Uber (a Uber pede que a loja mostre ao cliente). */}
      {carrier === 'uber_direct' && order.status === 'delivered' && !!order.delivery?.proof?.picture && (
        <section>
          <h2 className="font-display mb-3 text-[1.15rem] leading-tight font-normal text-ink">Foto da entrega</h2>
          <UberDeliveryProof orderId={order.id} delivery={order.delivery} audience="cliente" user={user} />
        </section>
      )}
    </>
  );
}
