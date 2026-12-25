import type { Order } from '@/types';

import type { OrderData } from './orderData';
import type { OrderPayments } from './orderPayments';
import type { OrderRefunds } from './orderRefunds';
import type { OrderShipping } from './orderShipping';
import type { OrderState } from './orderState';
import type { OrderView } from './orderView';

// Tudo que as partes da tela do pedido leem: estado, ações e as contas da
// tela, com o pedido já carregado.
export type OrderPageModel = OrderState &
  OrderData &
  OrderPayments &
  OrderRefunds &
  OrderShipping &
  OrderView & { order: Order };
