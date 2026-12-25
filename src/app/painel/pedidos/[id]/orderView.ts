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
  const nomeCliente = (customer?.name || (order as Order & { customerName?: string }).customerName || '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');
  const pecas = order.items.reduce((s, i) => s + i.quantity, 0);
  const carrierPedido =
    order.delivery?.carrier ??
    (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier;
  const envioCurto = !carrierPedido
    ? '-'
    : carrierPedido === 'pickup'
      ? 'Retirada'
      : carrierPedido === 'uber_direct'
        ? 'Motoboy'
        : carrierPedido.startsWith('correios_sedex')
          ? 'SEDEX'
          : carrierPedido.startsWith('correios_pac')
            ? 'PAC'
            : carrierPedido.startsWith('jadlog')
              ? 'Jadlog'
              : carrierNameVendor(carrierPedido);
  const isPickupOrder =
    (order.delivery?.carrier ??
      (order as unknown as { selectedShipping?: { carrier?: string } }).selectedShipping?.carrier) === 'pickup';
  return { timeline, customerPhone, subtotal, nomeCliente, pecas, carrierPedido, envioCurto, isPickupOrder };
}

export type OrderView = ReturnType<typeof orderView>;
