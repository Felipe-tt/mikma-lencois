'use client';

import Link from 'next/link';

import { NfeCard } from '@/components/painel/NfeCard';
import { PedidoSkeleton } from '@/components/painel/PainelAreaSkeletons';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { RegisterReturnModal } from '@/components/painel/RegisterReturnModal';
import { CopyStatus } from '@/components/ui/CopyStatus';
import { IconBox } from '@/components/ui/Icon';

import { DeliveryCard } from './DeliveryCard';
import { ItemsCard } from './ItemsCard';
import { OrderAlerts } from './OrderAlerts';
import { useOrderData } from './orderData';
import { OrderHeader } from './OrderHeader';
import { OrderHistory } from './OrderHistory';
import type { OrderPageModel } from './orderModel';
import { useOrderPayments } from './orderPayments';
import { useOrderRefunds } from './orderRefunds';
import { useOrderShipping } from './orderShipping';
import { useOrderState } from './orderState';
import { orderView } from './orderView';
import { OtherActions } from './OtherActions';
import { PaymentCard } from './PaymentCard';
import { PreparingActions } from './PreparingActions';
import { RecipientCard } from './RecipientCard';
import { RefundAlerts } from './RefundAlerts';
import { ShippedActions } from './ShippedActions';
import { TechnicalInfo } from './TechnicalInfo';

export default function PainelPedidoDetalhe({ params }: { params: Promise<{ id: string }> }) {
  const state = useOrderState(params);
  const data = useOrderData(state);
  const payments = useOrderPayments(state);
  const refunds = useOrderRefunds(state);
  const shipping = useOrderShipping({ ...state, ...refunds });
  const {
    order,
    loading,
    loadError,
    customer,
    copyMessage,
    hasNfeCert,
    returnModalOpen,
    setReturnModalOpen,
    setReturnRegistered,
  } = state;

  if (loading) return <PedidoSkeleton />;

  if (!order && loadError) {
    return <PanelErrorState message="Não foi possível carregar o pedido." onRetry={() => window.location.reload()} />;
  }
  if (!order) {
    return (
      <div className="panel-card panel-empty mx-auto max-w-5xl">
        <span className="panel-empty-icon">
          <IconBox size={20} />
        </span>
        <p className="text-[15px] font-medium text-ink sm:text-[13px]">Pedido não encontrado</p>
        <p className="mt-1 max-w-[40ch] text-[13px] text-faint sm:text-[12px]">
          Ele pode ter sido apagado, ou o link está incompleto.
        </p>
        <Link
          href="/painel/pedidos"
          className="btn-outline mt-4 inline-flex min-h-11 items-center px-5 text-[15px] sm:text-[12px]"
        >
          Ver todos os pedidos
        </Link>
      </div>
    );
  }

  const view = orderView({ order, customer });
  const m: OrderPageModel = { ...state, ...data, ...payments, ...refunds, ...shipping, ...view, order };

  // Pagamento: mesmo card, renderizado antes do Cliente quando o pedido
  // ainda espera pagamento (é o que a vendedora precisa ver primeiro).
  const paymentCard = <PaymentCard f={m} />;

  return (
    <div className="mx-auto max-w-5xl">
      <CopyStatus message={copyMessage} />
      <OrderHeader f={m} />

      <div className="flex flex-col gap-4">
        <OrderAlerts f={m} />

        <RefundAlerts f={m} />

        <PreparingActions f={m} />

        <ShippedActions f={m} />

        {order.status === 'pending_payment' && paymentCard}

        <ItemsCard f={m} />

        {/* ── Para quem vai: cliente e endereço juntos, como na etiqueta do pacote ── */}
        <RecipientCard f={m} />

        {order.status !== 'pending_payment' && paymentCard}

        <DeliveryCard f={m} />

        {/* ── Nota fiscal ── */}
        <NfeCard order={order} hasCertificate={hasNfeCert} />

        {/* ── Histórico do pedido ── */}
        <OrderHistory f={m} />

        {/* ── Info técnica ── */}
        <TechnicalInfo f={m} />

        <OtherActions f={m} />
      </div>

      {returnModalOpen && (
        <RegisterReturnModal
          order={order}
          customerName={customer?.name}
          onClose={() => setReturnModalOpen(false)}
          onDone={() => {
            setReturnModalOpen(false);
            setReturnRegistered(true);
          }}
        />
      )}
    </div>
  );
}
