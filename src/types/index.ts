import type { CartTap } from '@/lib/cart/cartTap';
import type { NfeRecord } from '@/lib/nfe/types';

// ─── Users ───────────────────────────────────────────────────────────────────
type UserRole = 'buyer' | 'seller' | 'admin';

export interface Address {
  cep: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface User {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  googleUid?: string;
  address?: Address;
  cpf?: string; // criptografado, opcional
  lgpdConsent: { date: string; version: string };
  createdAt: string;
  updatedAt?: string;
}

// ─── Products ────────────────────────────────────────────────────────────────
export interface ProductVariant {
  id: string;
  size: 'solteiro' | 'casal' | 'queen' | 'king' | 'berco' | 'unico';
  color: string;
  colorName?: string;
  fabric: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number; // centavos (preço do site)
  /** Preço da loja física, em centavos. O site cobra price (com o acréscimo das configurações). */
  storePrice?: number;
  weightKg: number; // peso por unidade (obrigatório para frete)
  images: string[];
  category: string;
  tags: string[];
  variants: ProductVariant[];
  active: boolean;
  createdAt: string;
  // Fabric specs (optional, shown in product detail)
  yarnCount?: string; // fiação do tecido, ex: "30/1", mostrado como "Fio 30/1"
  composition?: string; // e.g. "100% Algodão"
  weightGsm?: number; // e.g. 180 g/m²
  certifications?: string[]; // e.g. ["OEKO-TEX", "Fair Trade"]
  fronhaCount?: number; // só pra category "Jogos de cama": quantas fronhas vêm no jogo (solteiro geralmente 1, casal/queen/king geralmente 2). Ver src/lib/catalog/pillowcaseSwap.ts getFronhaCount() pro fallback quando ausente.
}

// ─── Reviews ─────────────────────────────────────────────────────────────────
export interface Review {
  id: string;
  productId: string;
  orderId: string;
  userId: string;
  userName: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  createdAt: string;
  /** Quando o cliente mudou a avaliação pela última vez. */
  editedAt?: string;
  /** Resposta da loja, escrita no painel. Aparece embaixo da avaliação. */
  reply?: { text: string; at: string };
}

// ─── Wishlist ────────────────────────────────────────────────────────────────
export interface Wishlist {
  productIds: string[];
  updatedAt: string;
}

// ─── Inventory ───────────────────────────────────────────────────────────────
export interface MovementLog {
  /** 'adjust' = correção de reserva pela auditoria; não move peças. */
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  reason: string;
  date: string;
  by?: string; // e-mail de quem registrou a movimentação
  saleId?: string; // agrupa itens vendidos juntos na mesma venda presencial
}

export interface InventoryItem {
  sku: string;
  productId: string;
  variant: ProductVariant;
  quantity: number;
  reserved: number;
  lowStockThreshold: number;
  history: MovementLog[];
  updatedAt: string;
}

// ─── Orders ──────────────────────────────────────────────────────────────────
export type OrderStatus =
  'pending_payment' | 'payment_expired' | 'paid' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderItem {
  productId: string;
  productName: string;
  sku: string;
  variant: ProductVariant;
  quantity: number;
  unitPrice: number; // centavos
  image?: string;
  note?: string; // ex: "Fronha trocada: Floral Rosa" — visível pro vendedor no painel
  swapSku?: string; // SKU da Fronha escolhida no lugar da padrão, teve estoque reservado junto
  swapQtyPerUnit?: number; // fronhas por UNIDADE deste item (multiplica por quantity na hora de reservar/liberar, ver src/lib/inventory/orderStockLines.ts). Validado server-side em src/lib/catalog/pillowcaseSwap.ts, nunca confia no valor do carrinho.
}

interface OrderTimelineEvent {
  status: OrderStatus | 'created' | 'payment_initiated' | 'payment_confirmed' | 'payment_expired' | 'payment_failed';
  at: string; // ISO string
  note?: string;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderItem[];
  status: OrderStatus;
  payment: (
    | {
        method: 'pix';
        txId: string;
        pixQrCode?: string;
        pixCopyPaste?: string;
        expiresAt?: unknown; // Timestamp do Firestore (ou ISO, em pedidos antigos)
        paidAt?: string;
        abacateSandbox?: boolean;
        // Pago por fora: pedidos novos só têm o booleano; quem marcou e a nota
        // ficam em orders/{id}/interno/custos. Leia com pagoPorFora.
        confirmedManually?: boolean;
        confirmedManuallyBy?: string;
        confirmedManuallyNote?: string;
      }
    | {
        method: 'card';
        installments: number;
        // Página de pagamento da operadora (cartão fora do site).
        checkoutUrl?: string;
        // Cartão no próprio site: cobrança `card_` e o final do cartão usado.
        txId?: string;
        cardBrand?: string;
        cardLastFour?: string;
        paidAt?: string;
        abacateSandbox?: boolean;
        // Pago por fora: pedidos novos só têm o booleano; quem marcou e a nota
        // ficam em orders/{id}/interno/custos. Leia com pagoPorFora.
        confirmedManually?: boolean;
        confirmedManuallyBy?: string;
        confirmedManuallyNote?: string;
      }
  ) & {
    // Pagamento que chegou com o pedido já cancelado/expirado.
    lateCaptureTxId?: string;
    lateCaptureAt?: string;
    // Cobranças pagas a mais (o mesmo pedido pago duas vezes) e as já estornadas.
    duplicateTxIds?: string[];
    duplicateRefundedTxIds?: string[];
    duplicateCents?: Record<string, number>;
    // Pedido pago e cancelado: 'pending' até o lojista marcar o estorno.
    refundStatus?: 'pending' | 'processing' | 'done';
    /** Quando o estorno em andamento começou (ms). */
    refundClaimAt?: number;
    refundedAt?: string;
    // Contestação aberta pelo cliente no banco/cartão (webhook *.disputed).
    // chargeId: só quando a contestação é da cobrança paga em dobro.
    dispute?: { state: 'open' | 'won' | 'lost'; reason?: string; at: string; chargeId?: string };
  };
  delivery: {
    carrier:
      | 'melhor_envio'
      | 'correios_pac'
      | 'correios_sedex'
      | 'jadlog_package'
      | 'jadlog_expresso'
      | 'pickup'
      | 'uber_direct'
      | 'manual'
      | null;
    trackingCode?: string;
    trackingUrl?: string; // URL real da entrega (Uber Direct: link de rastreio em tempo real)
    melhorEnvioOrderId?: string;
    uberDirectDeliveryId?: string;
    uberSandbox?: boolean;
    uberQuoteId?: string; // só em pedidos antigos (o despacho sempre recota)
    labelUrl?: string;
    priceCents?: number; // valor efetivamente cobrado do cliente (pode ser 0 com frete grátis)
    // Custos abaixo marcados com [custos]: pedidos novos guardam em
    // orders/{id}/interno/custos (o cliente lê o pedido); aqui só nos antigos.
    // Leia com comCustosInternos (lib/orders/internalCosts.ts).
    realPriceCents?: number; // [custos] custo real de despacho, mesmo com frete grátis
    dispatchedAt?: string;
    readyAt?: string; // retirada na loja: quando a loja avisou que está pronto (ISO)
    deliveredAt?: string;
    estimatedDelivery?: string;
    estimatedDays?: number;
    transitDays?: number; // só o transporte, sem os dias para postar (o e-mail de envio conta daqui)
    // Uber Direct, atualizados pelo webhook
    courierName?: string; // Nome do entregador
    courierPhone?: string; // Telefone mascarado do entregador
    courierPhoto?: string; // Foto do entregador (img_href)
    courierVehicle?: string; // vehicle_type (car, bicycle, scooter…)
    dropoffEta?: string; // ETA de entrega (ISO)
    pickupEta?: string; // ETA de coleta na loja (ISO)
    courierLat?: number; // Posição ao vivo do entregador (atualizada a cada courier_update)
    courierLng?: number;
    courierLocationAt?: string; // ISO, quando essa posição foi recebida
    routePoints?: Array<{ lat: number; lng: number }>; // rota da loja até o cliente (calculada 1x quando o motoboy é atribuído)
    pickupPoint?: { lat: number; lng: number }; // onde a Uber coleta (loja)
    dropoffPoint?: { lat: number; lng: number }; // onde a Uber entrega (cliente)
    courierCar?: string; // marca e modelo ("Toyota Prius")
    courierCarColor?: string;
    courierPlate?: string;
    courierRating?: number;
    uberLastStatus?: string; // último status da corrida (pending, pickup, pickup_complete, dropoff…)
    pickupImminentAt?: string; // ISO, entregador a 1 minuto da loja (courier_imminent)
    dropoffImminentAt?: string; // ISO, entregador a 1 minuto do cliente
    pinRequired?: boolean; // a corrida pede o código de entrega
    pin?: string; // código de 4 números que o cliente fala ao entregador
    // [custos] Pedidos novos: interno/custos.courierCall (o cliente não usa).
    courierCallPhone?: string; // número anônimo da Uber para a loja ligar ao entregador
    courierCallPin?: string; // código que esse número pede para conectar ao entregador
    // Foto e assinatura copiadas para o Storage (lib/shipping/uberProof.ts), só a equipe lê o arquivo
    proof?: { deliveryId: string; picture?: string; signature?: string; signerName?: string; savedAt: string };
    courierSpot?: string; // onde o entregador diz que parou (unmarked_location_description)
    // Corrida de volta quando ninguém recebe (lib/shipping/uberDeliverySync.ts, applyUberReturnStatus).
    // Os valores (feeCents, from*) são [custos], em uberReturnFees[id].
    uberReturn?: {
      id: string;
      fromDeliveryId: string;
      status: string;
      startedAt: string;
      updatedAt?: string;
      deliveredAt?: string;
      trackingUrl?: string;
      feeCents?: number;
      fromFeeCents?: number;
      fromShippingCostCents?: number;
    };
    shippingCostCents?: number; // [custos] custo cotado pela transportadora no despacho (caixa de frete)
    uberFinalFeeCents?: number; // [custos] custo final que a Uber cobrou pela corrida entregue
    uberFeeCheckedFor?: string; // [custos] corrida cujo custo final já foi conferido
    // [custos] Pedidos de reembolso feitos à Uber pelo painel (api/painel/pedidos/[id]/uber-reembolso)
    uberCanceledRides?: Array<{ id: string; at: string }>; // corridas canceladas pela Uber (reembolso de entregador que cancelou)
    uberRefundRequests?: Array<{
      deliveryId: string;
      reason: string;
      amountCents: number;
      at: string;
      by: string;
      ok: boolean;
      message: string;
    }>;
    // [custos] Reembolsos registrados pela Uber (lib/shipping/uberDeliverySync.ts, recordUberRefund)
    uberRefunds?: Array<{
      id: string;
      at: string;
      currency?: string;
      uberCents: number;
      partnerCents: number;
      reasons: Array<{ reason: string; faultOf?: string; items: string[] }>;
    }>;
  };
  address: Address;
  totalCents: number;
  discountCents?: number;
  couponCode?: string;
  clientIp?: string; // IP de quem finalizou a compra, só pra sinalização de fraude no painel (nunca exposto ao cliente)
  addressKey?: string; // hash normalizado do endereço, indexável, usado só pra cruzar pedidos no /api/painel/pedidos/[orderId]/fraud-signals
  createdAt: string;
  updatedAt?: string;
  timeline?: OrderTimelineEvent[];
  nfe?: NfeRecord; // nota fiscal de produção (ver src/lib/nfe)
  nfeTeste?: NfeRecord; // nota de teste, em homologação
  // Detector de golpe: só se o envio está segurado. A avaliação completa
  // fica em orderRisk/{id}, que só a equipe lê (ver src/lib/orders/risk.ts).
  risk?: { hold?: boolean; releasedAt?: string };
  customerName?: string;
  customerEmail?: string;
  // Cancelado com o pacote já com a transportadora: as peças só voltam ao
  // estoque quando a equipe marca que o pacote chegou de volta na loja.
  restockPending?: boolean;
  restockedAt?: string;
  // Cliente pediu, pelo site, para desistir da compra já paga (CDC, art. 49;
  // Decreto 7.962, art. 5º). A equipe cancela e devolve o dinheiro.
  cancelRequest?: { at: string };
}

// ─── Trocas e devoluções ─────────────────────────────────────────────────────
export type ReturnType = 'troca' | 'devolucao';
export type ReturnStatus = 'solicitada' | 'aprovada' | 'recusada' | 'concluida';

export interface ReturnItem {
  sku: string;
  productId: string;
  productName: string;
  variant: ProductVariant;
  quantity: number;
  swapSku?: string; // fronha trocada nesse item (Jogo de Cama), pra reestocar ela também na devolução
  swapQtyPerUnit?: number;
}

export interface ReturnRequest {
  id: string;
  orderId: string;
  userId: string;
  customerName?: string;
  type: ReturnType;
  reason: string;
  items: ReturnItem[];
  status: ReturnStatus;
  restocked: boolean; // true assim que a devolução ao estoque já foi feita
  refundCents?: number; // valor devolvido, se for devolução com reembolso
  note?: string; // observação interna do vendedor
  createdAt: string;
  updatedAt?: string;
  createdBy?: string; // nome de quem registrou no painel, ou 'cliente'
}

// ─── Cart ────────────────────────────────────────────────────────────────────
export interface CartItem {
  productId: string;
  productName: string;
  sku: string;
  variant: ProductVariant;
  quantity: number;
  unitPrice: number;
  image: string;
  note?: string; // ex: troca de fronha escolhida num Jogo de Cama
  swapSku?: string; // SKU da Fronha escolhida no lugar da padrão, pra reservar estoque dela também
  swapQtyPerUnit?: number; // fronhas por UNIDADE deste item — escala com quantity, não é um total fixo
  swapImage?: string; // só para mostrar: miniatura da fronha escolhida
}

export interface SharedCartEdit {
  by: string;
  text: string;
  at: number;
}

export interface Cart {
  userId: string;
  items: CartItem[];
  reservedUntil?: string; // ISO, expira em 15min
  updatedAt: string;
  /** Cupom aplicado no carrinho; o servidor revalida no pagamento. */
  couponCode?: string | null;
  /** Último toque gravado (ver src/lib/cart/cartTap.ts). */
  tap?: CartTap | null;
  /** Link "Montar junto" ligado (ver src/lib/cart/sharedCart.ts). */
  share?: {
    token: string;
    expiresAt: { toMillis(): number };
    lastEdit?: SharedCartEdit;
    ownerName?: string;
    /** Últimas mudanças feitas pelo link, da mais antiga pra mais nova. */
    log?: SharedCartEdit[];
    /** SKU → nome de quem colocou o produto. */
    addedBy?: Record<string, string>;
    /** Quem está com o link aberto (id do navegador → nome, último sinal). */
    viewers?: Record<string, { name: string; at: number; owner?: boolean }>;
    /** Sessões que entraram pelo link atual (uid → quando): só elas leem o carrinho. */
    members?: Record<string, number>;
    /** Pedido pago a partir deste carrinho: o link vira só a tela de "pedido feito". */
    /** Recados trocados no "Montar junto", do mais antigo pro mais novo. */
    chat?: SharedCartEdit[];
    /** SKU → nomes de quem curtiu o item. */
    likes?: Record<string, string[]>;
    paidAt?: number;
    paidItems?: number;
    /** Quando alguém entrou pelo link pela primeira vez. */
    joinedAt?: number;
    /** Dono no checkout: até essa hora quem tem o link não mexe nos itens. */
    lockedUntil?: number | null;
  };
}

// ─── Coupons ─────────────────────────────────────────────────────────────────
export type CouponType = 'percent' | 'fixed';

export interface Coupon {
  code: string;
  type: CouponType;
  value: number;
  minOrderCents?: number;
  expiresAt: string;
  maxUses?: number;
  usedCount: number;
  active: boolean;
  /** Usos por cliente (vazio: sem limite por cliente). */
  maxUsesPerCustomer?: number | null;
  /** Só na primeira compra paga do cliente. */
  firstPurchaseOnly?: boolean;
}

// ─── Mensagens (caixa de e-mail no painel) ──────────────────────────────────
export interface EmailAttachment {
  filename: string;
  contentType: string;
  /** Caminho privado no Storage (o painel pede o endereço na hora). */
  path?: string;
  /** Anexos antigos: URL pública de antes (a limpeza diária fecha o acesso). */
  url?: string;
  isImage: boolean;
}

export interface EmailMessage {
  id: string;
  direction: 'inbound' | 'outbound';
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
  createdAt: string;
  /** UID do seller/admin que enviou (só presente em direction: outbound) */
  sentBy?: string;
  /** SPF/DKIM/DMARC do remetente (só inbound; ausente em mensagens antigas) */
  senderAuth?: 'pass' | 'fail' | 'none';
}

export interface Conversation {
  id: string;
  /** E-mail do cliente, usado para agrupar a thread */
  customerEmail: string;
  customerName?: string;
  lastMessagePreview: string;
  lastMessageAt: string;
  /** true se a última mensagem inbound ainda não foi lida no painel */
  unread: boolean;
  messageCount: number;
}
