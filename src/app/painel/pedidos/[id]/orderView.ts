import { onlyDigits } from '@/lib/shared/masks';
import { carrierNameVendor } from '@/lib/shipping/carriers';
import type { Order, User } from '@/types';

// Contas e rótulos da tela, feitos com o pedido já carregado.
/** Nome curto da entrega (resumo do topo do pedido). */
function shortCarrierName(carrier: string | null | undefined): string {
  if (!carrier) return '-';
  if (carrier === 'pickup') return 'Retirada';
  if (carrier === 'uber_direct') return 'Motoboy';
  if (carrier.startsWith('correios_sedex')) return 'SEDEX';
  if (carrier.startsWith('correios_pac')) return 'PAC';
  if (carrier.startsWith('jadlog')) return 'Jadlog';
  return carrierNameVendor(carrier);
}

export function orderView({ order, customer }: { order: Order; customer: User | null }) {
  const timeline = [...(order.timeline ?? [])].reverse();
  // Só dígitos, sem o 55 (o cadastro guarda o celular com DDD).
  const customerPhone =
    onlyDigits((customer as (User & { phone?: string }) | null)?.phone ?? '').replace(/^55(?=\d{10,11}$)/, '') || null;
  const subtotal = order.items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const customerName = (customer?.name || (order as Order & { customerName?: string }).customerName || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');
  const pieceCount = order.items.reduce((s, i) => s + i.quantity, 0);
  const orderCarrier =
    order.delivery?.carrier ??
    (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;
  const shortShipping = shortCarrierName(orderCarrier);
  const isPickupOrder =
    (order.delivery?.carrier ??
      (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier) === 'pickup';
  return {
    timeline,
    customerPhone,
    subtotal,
    nomeCliente: customerName,
    pecas: pieceCount,
    carrierPedido: orderCarrier,
    envioCurto: shortShipping,
    isPickupOrder,
  };
}

export type OrderView = ReturnType<typeof orderView>;
