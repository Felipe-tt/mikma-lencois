import type { Order } from '@/types';

import type { OrderAccess } from './orderAccess';
import type { CustomerOrderState } from './orderState';
import type { OrderView } from './orderView';

// Tudo que as partes da página do pedido leem, com o pedido já carregado.
export type CustomerOrderModel = CustomerOrderState & OrderAccess & OrderView & { order: Order };
