/** Tipos dos pedidos sem dependência de servidor, para o cliente importar. */
import type { Order } from '@/types';

type Delivery = Order['delivery'];

/** Custos da volta do pacote (Uber), por id da corrida de volta. */
interface CustosVolta {
  fromShippingCostCents?: number;
  fromFeeCents?: number;
  feeCents?: number;
}

export interface CustosInternos {
  /** Custo real do frete cotado no checkout, mesmo com frete grátis. */
  realPriceCents?: number;
  /** Custo cotado pela transportadora no despacho (caixa de frete). */
  shippingCostCents?: number;
  uberFinalFeeCents?: number;
  uberFeeCheckedFor?: string;
  uberReturnFees?: Record<string, CustosVolta>;
  uberCanceledRides?: NonNullable<Delivery['uberCanceledRides']>;
  uberRefundRequests?: NonNullable<Delivery['uberRefundRequests']>;
  uberRefunds?: NonNullable<Delivery['uberRefunds']>;
  /** Eventos do histórico com as notas da equipe (lib/orders/gravarTimeline.ts). */
  timeline?: Array<{ status: string; at: string; note?: string }>;
  /** Pagamento marcado por fora: quem marcou e a observação. */
  confirmedManuallyBy?: string;
  confirmedManuallyNote?: string;
  /** Número anônimo da Uber para a loja ligar ao entregador da corrida. */
  courierCall?: { deliveryId: string; phone?: string; pin?: string };
}
