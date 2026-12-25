import { onlyDigits } from '@/lib/shared/masks';
import { carrierNameVendor } from '@/lib/shipping/carriers';
import type { Order, User } from '@/types';

// Contas e rótulos da tela, feitos com o pedido já carregado.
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
  const shortShipping = !orderCarrier
    ? '-'
    : orderCarrier === 'pickup'
      ? 'Retirada'
      : orderCarrier === 'uber_direct'
        ? 'Motoboy'
        : orderCarrier.startsWith('correios_sedex')
          ? 'SEDEX'
          : orderCarrier.startsWith('correios_pac')
            ? 'PAC'
            : orderCarrier.startsWith('jadlog')
              ? 'Jadlog'
              : carrierNameVendor(orderCarrier);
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
