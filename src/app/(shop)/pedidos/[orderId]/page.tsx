'use client';

import { PIXModal } from '@/components/checkout/PIXModal';
import { GuestOrderAccess } from '@/components/order/GuestOrderAccess';
import { OrderPageSkeleton } from '@/components/order/OrderPageSkeleton';

import { CardRefused } from './CardRefused';
import { useOrderAccess } from './orderAccess';
import { OrderHeader } from './OrderHeader';
import { OrderMain } from './OrderMain';
import type { CustomerOrderModel } from './orderModel';
import { OrderProgress } from './OrderProgress';
import { OrderSidebar } from './OrderSidebar';
import { useCustomerOrderState } from './orderState';
import { orderView } from './orderView';
import { PaymentNotices } from './PaymentNotices';
import { TrackingSection } from './TrackingSection';

// ─── Component ────────────────────────────────────────────────────────────────

export default function OrderDetailPage() {
  const state = useCustomerOrderState();
  const access = useOrderAccess(state);
  const { orderId, user, loading, order, pixTimeUp, now, newPix, setNewPix } = state;
  const { opening, openedUid, accountHere, notFound, accessError } = { ...state, ...access };

  if ((opening || (!!openedUid && user?.uid !== openedUid)) && !accountHere) return <OrderPageSkeleton />;
  // Sem sessão aqui, ou o pedido não é da sessão aberta: quem tem conta entra,
  // quem comprou sem cadastro recebe o link no e-mail da compra.
  if (!loading && !user) return <GuestOrderAccess orderId={orderId} signedIn={false} error={accessError} />;
  // Cartão recusado com a página aberta: o pedido é desfeito no servidor.
  if (notFound && order?.status === 'pending_payment' && order.payment.method === 'card') return <CardRefused />;
  if (notFound) return <GuestOrderAccess orderId={orderId} signedIn error={accessError} />;
  if (loading || !order) return <OrderPageSkeleton />;

  const view = orderView({ order, pixTimeUp, now });
  const f: CustomerOrderModel = { ...state, ...access, ...view, order };
  const { trackingIsPriority } = view;

  return (
    <div>
      <OrderHeader f={f} />

      {/* Entrega e ajuda ao lado desde o topo: embaixo de tudo, e com a página
          presa em 56rem, sobrava um terço da tela vazio no computador. */}
      <div className="container-shop grid grid-cols-1 items-start gap-6 py-6 sm:py-8 md:grid-cols-[minmax(0,1fr)_300px] lg:gap-10 xl:grid-cols-[minmax(0,1fr)_360px] imenso:grid-cols-[minmax(0,1fr)_460px]">
        <div className="min-w-0">
          <OrderProgress f={f} />

          {/* ── Rastreio em destaque, pedido já a caminho/entregue ──── */}
          {trackingIsPriority && (
            <div className="mb-8 flex flex-col gap-6">
              <TrackingSection f={f} />
            </div>
          )}

          <PaymentNotices f={f} />

          {/* Monitor largo: itens e histórico lado a lado. */}
          <div className="flex flex-col gap-6 amplo:grid amplo:grid-cols-2 amplo:items-start amplo:gap-8">
            <OrderMain f={f} />

            {/* Rastreio, some daqui quando é prioridade (já foi promovido lá em cima) */}
            {!trackingIsPriority && <TrackingSection f={f} />}
          </div>
        </div>

        <aside aria-label="Resumo do pedido" className="flex flex-col gap-4">
          <OrderSidebar f={f} />
        </aside>
      </div>

      {newPix && (
        <PIXModal
          qrCode={newPix.qrCode}
          copyPaste={newPix.copyPaste}
          orderId={order.id}
          totalCents={newPix.totalCents ?? order.totalCents}
          expiresAt={newPix.expiresAt}
          onClose={() => setNewPix(null)}
        />
      )}
    </div>
  );
}
