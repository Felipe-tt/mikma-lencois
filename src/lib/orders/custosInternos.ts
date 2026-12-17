/**
 * src/lib/orders/custosInternos.ts
 * Custos do envio e conversas com a Uber, que o cliente não pode ver.
 *
 * O dono do pedido lê orders/{id} direto pelo Firestore (status do PIX e
 * rastreio ao vivo), e a regra não esconde campo. Por isso esses dados
 * ficam em orders/{id}/interno/custos, que só a equipe lê e só o servidor
 * grava. Pedidos de antes da mudança ainda têm os campos em delivery:
 * quem lê junta os dois com comCustosInternos (o documento novo vale mais).
 *
 * Sem acesso ao banco: serve ao servidor (Admin SDK) e ao painel.
 */
import type { DocumentReference } from 'firebase-admin/firestore';
import type { Order } from '@/types';

export const CUSTOS_COLLECTION = 'interno';
export const CUSTOS_DOC = 'custos';

type Delivery = Order['delivery'];

/** Custos da volta do pacote (Uber), por id da corrida de volta. */
export interface CustosVolta {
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
}

/** Documento de custos de um pedido (Admin SDK). */
export function custosRef(orderRef: DocumentReference): DocumentReference {
  return orderRef.collection(CUSTOS_COLLECTION).doc(CUSTOS_DOC);
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = <T,>(a: unknown, b: unknown): T[] | undefined =>
  Array.isArray(a) || Array.isArray(b) ? [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])] as T[] : undefined;

type ComCustos<D> = D & Pick<Delivery, 'realPriceCents' | 'shippingCostCents' | 'uberFinalFeeCents' | 'uberFeeCheckedFor'
  | 'uberCanceledRides' | 'uberRefundRequests' | 'uberRefunds' | 'uberReturn'>;

/**
 * Entrega do pedido com os custos internos por cima. Valor do documento de
 * custos vale mais; sem ele, fica o que o pedido antigo tinha gravado. As
 * listas somam as duas partes (pedido antigo que ganhou item novo depois).
 */
export function comCustosInternos<D extends object>(delivery: D | null | undefined, custos: CustosInternos | null | undefined): ComCustos<D> {
  const d = (delivery ?? {}) as D & Partial<Delivery>;
  const c = custos ?? {};
  const out: Record<string, unknown> = { ...d };
  for (const k of ['realPriceCents', 'shippingCostCents', 'uberFinalFeeCents'] as const) {
    const v = num(c[k]) ?? num(d[k]);
    if (v !== undefined) out[k] = v;
  }
  const checked = typeof c.uberFeeCheckedFor === 'string' ? c.uberFeeCheckedFor : d.uberFeeCheckedFor;
  if (checked !== undefined) out.uberFeeCheckedFor = checked;
  for (const k of ['uberCanceledRides', 'uberRefundRequests', 'uberRefunds'] as const) {
    const v = list(d[k], c[k]);
    if (v) out[k] = v;
  }
  const ret = d.uberReturn;
  const fees = ret?.id ? c.uberReturnFees?.[ret.id] : undefined;
  if (ret && fees) {
    const merged: Record<string, unknown> = { ...ret };
    for (const k of ['fromShippingCostCents', 'fromFeeCents', 'feeCents'] as const) {
      const v = num(fees[k]);
      if (v !== undefined) merged[k] = v;
    }
    out.uberReturn = merged;
  }
  return out as ComCustos<D>;
}
