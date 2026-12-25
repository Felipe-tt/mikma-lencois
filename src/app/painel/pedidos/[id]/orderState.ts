import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { useCopyStatus } from '@/components/ui/CopyStatus';
import { useStoreSettings } from '@/lib/hooks/useStoreSettings';
import { useUberSync } from '@/lib/hooks/useUberSync';
import { comCustosInternos } from '@/lib/orders/custosInternos';
import { juntarTimeline } from '@/lib/orders/timelineInterna';
import type { CustosInternos } from '@/lib/orders/types';
import type { Order, User } from '@/types';

// Pedido, custos internos e o estado dos botões da tela do pedido no painel.
export function useOrderState(params: Promise<{ id: string }>) {
  const { id } = use(params);
  const { user } = useAuth();
  const router = useRouter();
  const [pedido, setOrder] = useState<Order | null>(null);
  // Custos do frete e da Uber ficam fora do pedido (o cliente lê o pedido):
  // orders/{id}/interno/custos, só a equipe lê. Pedido antigo os tem no pedido.
  const [custos, setCustos] = useState<CustosInternos | null>(null);
  // Notas da equipe no histórico e quem marcou o pagamento também ficam lá.
  const order = useMemo((): Order | null => {
    if (!pedido) return null;
    const timeline = juntarTimeline(pedido.timeline, custos?.timeline as Order['timeline']);
    const payment = {
      ...pedido.payment,
      ...(custos?.confirmedManuallyBy ? { confirmedManuallyBy: custos.confirmedManuallyBy } : {}),
      ...(custos?.confirmedManuallyNote ? { confirmedManuallyNote: custos.confirmedManuallyNote } : {}),
    } as Order['payment'];
    return { ...pedido, payment, timeline, delivery: comCustosInternos(pedido.delivery, custos) };
  }, [pedido, custos]);
  // Certificado da nota fiscal importado? (settings guarda só a validade)
  const hasNfeCert = !!useStoreSettings().data?.nfeCertificado;
  useUberSync(
    order?.id,
    order?.delivery?.carrier === 'uber_direct' && !!order.delivery.uberDirectDeliveryId && order.status === 'shipped',
    user,
  );
  const [customer, setCustomer] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [trackingCode, setTrackingCode] = useState('');
  // Código da etiqueta gerada aqui: já entra no campo do despacho (e sai se a
  // etiqueta for cancelada). Estável, para o efeito do cartão não repetir.
  const setTrackingFromLabel = useCallback((code: string) => setTrackingCode(code), []);
  const [pasteFailed, setPasteFailed] = useState(false);
  // "Colado" no lugar de "Colar" por 1,5 s: antes o toque não dava sinal
  // nenhum e a pessoa colava de novo para ter certeza.
  const [pasted, setPasted] = useState(false);
  const pastedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (pastedTimer.current) clearTimeout(pastedTimer.current);
    },
    [],
  );
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [restocking, setRestocking] = useState(false);
  const [restockError, setRestockError] = useState<string | null>(null);
  const { copied, message: copyMessage, copy: copyWithStatus } = useCopyStatus();
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [cancellingDelivery, setCancellingDelivery] = useState(false);
  const [cancelDeliveryError, setCancelDeliveryError] = useState<string | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [keepError, setKeepError] = useState<string | null>(null);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);
  const [simulatingPayment, setSimulatingPayment] = useState(false);
  const [simulatePaymentError, setSimulatePaymentError] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [markPaidError, setMarkPaidError] = useState<string | null>(null);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnRegistered, setReturnRegistered] = useState(false);
  const [loadError, setLoadError] = useState(false);

  return {
    id,
    user,
    router,
    pedido,
    setOrder,
    custos,
    setCustos,
    order,
    hasNfeCert,
    customer,
    setCustomer,
    loading,
    setLoading,
    updating,
    setUpdating,
    deleting,
    setDeleting,
    trackingCode,
    setTrackingCode,
    setTrackingFromLabel,
    pasteFailed,
    setPasteFailed,
    pasted,
    setPasted,
    pastedTimer,
    refunding,
    setRefunding,
    refundError,
    setRefundError,
    restocking,
    setRestocking,
    restockError,
    setRestockError,
    copied,
    copyMessage,
    copyWithStatus,
    dispatchError,
    setDispatchError,
    cancellingDelivery,
    setCancellingDelivery,
    cancelDeliveryError,
    setCancelDeliveryError,
    cancellingOrder,
    setCancellingOrder,
    keeping,
    setKeeping,
    keepError,
    setKeepError,
    cancelOrderError,
    setCancelOrderError,
    simulatingPayment,
    setSimulatingPayment,
    simulatePaymentError,
    setSimulatePaymentError,
    markingPaid,
    setMarkingPaid,
    markPaidError,
    setMarkPaidError,
    returnModalOpen,
    setReturnModalOpen,
    returnRegistered,
    setReturnRegistered,
    loadError,
    setLoadError,
  };
}

export type OrderState = ReturnType<typeof useOrderState>;
