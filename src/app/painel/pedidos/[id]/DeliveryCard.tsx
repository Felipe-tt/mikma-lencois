import { TrackingTimeline } from '@/components/tracking/TrackingTimeline';
import { Card } from '@/components/ui/Card';
import { IconTruck, IconBox } from '@/components/ui/Icon';
import { InfoRow } from '@/components/ui/InfoRow';
import { SwapText } from '@/components/ui/SwapText';
import { carrierNameVendor, trackingUrl, isCorreios } from '@/lib/shipping/carriers';
import { formatWhen as quando } from '@/lib/utils/format';

import { formatDateTime } from './orderLabels';
import type { OrderPageModel } from './orderModel';

// Entrega e rastreio.
export function DeliveryCard({ f }: { f: OrderPageModel }) {
  const { order, copied, copy, isPickupOrder } = f;
  return (
    <>
      {/* ── Entrega / Rastreio ── */}
      {order.delivery &&
        !isPickupOrder &&
        (order.delivery.dispatchedAt ||
          order.delivery.estimatedDelivery ||
          (order.delivery.trackingCode && order.status !== 'shipped')) && (
          <Card variant="ficha" title="Entrega" icon={IconTruck}>
            <InfoRow
              label="Transportadora"
              value={order.delivery.carrier ? carrierNameVendor(order.delivery.carrier) : 'Não definida'}
            />
            <InfoRow
              label="Despachado em"
              value={order.delivery.dispatchedAt ? quando(order.delivery.dispatchedAt) : null}
            />
            <InfoRow
              label="Previsão"
              value={order.delivery.estimatedDelivery ? formatDateTime(order.delivery.estimatedDelivery) : null}
            />
            {/* Pedido a caminho já mostra o código no cartão de ação lá em
                cima; aqui ele aparecia de novo (e uma terceira vez no
                Rastreamento). */}
            {order.delivery.trackingCode && order.status !== 'shipped' && (
              <div className="py-2.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[14px] text-faint sm:text-[12px]">Código de rastreio</span>
                  <button
                    onClick={() => copy(order.delivery!.trackingCode!, 'tracking')}
                    className="relative text-[15px] font-semibold text-clay transition-colors after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:text-clay-d sm:text-[12px]"
                  >
                    <SwapText show={copied === 'tracking' ? 'Copiado!' : 'Copiar'} options={['Copiar', 'Copiado!']} />
                  </button>
                </div>
                <p className="mb-2 font-mono text-[15px] font-bold text-ink sm:text-[13px]">
                  {order.delivery.trackingCode}
                </p>
                {(() => {
                  const url = order.delivery.carrier
                    ? trackingUrl(order.delivery.carrier, order.delivery.trackingCode)
                    : null;
                  return url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center text-[15px] font-semibold text-clay transition-colors hover:text-clay-d sm:text-[12px]"
                    >
                      Rastrear na transportadora
                    </a>
                  ) : null;
                })()}
              </div>
            )}
          </Card>
        )}

      {/* ── Rastreamento só depois do envio (antes não há o que rastrear).
             Correios/Jadlog; Uber Direct já tem o card
             próprio "entregador em tempo real" acima, com ETA e link do
             mapa) ── */}
      {order.delivery?.carrier &&
        order.delivery.carrier !== 'pickup' &&
        order.delivery.carrier !== 'manual' &&
        order.delivery.carrier !== 'uber_direct' &&
        (order.delivery.trackingCode || order.status === 'shipped' || order.status === 'delivered') && (
          <section className="bg-paper border border-mist overflow-hidden rounded-2xl">
            <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
              <IconBox size={16} className="shrink-0 text-clay" />
              <h2 className="font-sans text-[15px] font-semibold text-ink">Onde o pacote está</h2>
            </div>
            <div className="px-5 pt-2 pb-4">
              <TrackingTimeline
                trackingCode={
                  isCorreios(order.delivery.carrier!) && order.delivery.trackingCode
                    ? order.delivery.trackingCode
                    : undefined
                }
                orderId={isCorreios(order.delivery.carrier!) && order.delivery.trackingCode ? undefined : order.id}
                carrierName={carrierNameVendor(order.delivery.carrier!)}
                entregue={order.status === 'delivered'}
              />
            </div>
          </section>
        )}
    </>
  );
}
