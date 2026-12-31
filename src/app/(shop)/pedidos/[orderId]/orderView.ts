import { customerTimeline } from '@/lib/orders/customerTimeline';
import { trackingUrl, isCorreios } from '@/lib/shipping/carriers';
import type { Order } from '@/types';

import { orderSteps } from './orderSteps';

// Contas da página com o pedido já carregado: etapa, rastreio e vencimento do PIX.
export function orderView({ order, pixTimeUp, now }: { order: Order; pixTimeUp: boolean; now: number | null }) {
  const isCancelled = order.status === 'cancelled';
  const { steps, current: currentStep } = orderSteps(order);
  const carrier = order.delivery?.carrier ?? null;
  const trackCode = order.delivery?.trackingCode;
  // Pra Correios (PAC/SEDEX), rastreia direto pelo código (Link&Track).
  // Outras transportadoras usam o orderId (a API devolve o código salvo
  // no pedido e o link de rastreio da transportadora).
  const useCorreiosTracking = !!carrier && isCorreios(carrier) && !!trackCode;
  // Uber Direct: usa a trackingUrl da entrega (link em tempo real do Uber), não código
  let trackingLink: string | null = null;
  if (carrier === 'uber_direct') trackingLink = order.delivery?.trackingUrl ?? null;
  else if (carrier && trackCode) trackingLink = trackingUrl(carrier, trackCode);
  const timeline = customerTimeline(order.timeline).reverse();

  // Quando o pedido já foi despachado, rastrear é a informação que o
  // cliente abriu a página pra ver, não devia ficar escondido depois
  // da lista de itens e do histórico. Promove pro topo nesses casos.
  // Vencimento do PIX (Timestamp do Firestore ou ISO). Quando passa, a tela
  // já oferece um novo código, sem esperar o servidor marcar como expirado.
  const pixExpiresIso = (() => {
    if (order.payment.method !== 'pix') return undefined;
    const raw = order.payment.expiresAt as { toDate?: () => Date } | string | undefined;
    const d = typeof raw === 'string' ? new Date(raw) : raw?.toDate?.();
    return d && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
  })();
  const pixExpired = pixTimeUp || (!!pixExpiresIso && now !== null && new Date(pixExpiresIso).getTime() <= now);

  const trackingIsPriority = !!carrier && (order.status === 'shipped' || order.status === 'delivered');
  // Pedido a caminho com rastreio dos Correios/Jadlog: código, "Rastrear" e
  // "Já recebi" sobem para o bloco do topo. No celular eles ficavam no fim
  // da página, depois de itens, histórico e ajuda.
  const trackingOnTop = trackingIsPriority && carrier !== 'pickup' && carrier !== 'manual' && carrier !== 'uber_direct';
  return {
    isCancelled,
    steps,
    currentStep,
    carrier,
    trackCode,
    useCorreiosTracking,
    rastreioUrl: trackingLink,
    timeline,
    pixExpiresIso,
    pixExpired,
    trackingIsPriority,
    trackingOnTop,
  };
}

export type OrderView = ReturnType<typeof orderView>;
