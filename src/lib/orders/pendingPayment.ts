// Pedidos aguardando pagamento que o cliente ainda pode pagar: o PIX dentro
// do prazo e o cartão com a página de pagamento já aberta. O checkout avisa
// de ambos para não gerar outro pedido; "Meus pedidos" muda o texto.

interface PendingLike {
  id: string;
  status: string;
  totalCents: number;
  payment?: {
    method?: string;
    pixCopyPaste?: string;
    expiresAt?: unknown;
    checkoutUrl?: string;
  } | null;
}

/** Vencimento do PIX: Timestamp do Firestore ou ISO (pedidos antigos). */
export function pixExpiry(expiresAt: unknown): Date | null {
  if (typeof expiresAt === 'string') {
    const d = new Date(expiresAt);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const ts = expiresAt as { toDate?: () => Date } | null | undefined;
  return ts?.toDate?.() ?? null;
}

/** O pedido tem um PIX gerado e ainda dentro do prazo. */
export function hasValidPix(order: PendingLike, now = Date.now()): boolean {
  if (order.status !== 'pending_payment' || !order.payment?.pixCopyPaste) return false;
  const exp = pixExpiry(order.payment.expiresAt);
  return !!exp && exp.getTime() > now;
}

/** Só endereço https: o link vem do pedido e vira destino de navegação. */
function safeCheckoutUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export interface PendingPix {
  id: string;
  totalCents: number;
}
export interface PendingCard {
  id: string;
  totalCents: number;
  checkoutUrl: string;
}

/** O PIX e o cartão pendentes mais recentes (a lista vem da mais nova). */
export function findPendingPayments(
  orders: PendingLike[],
  now = Date.now(),
): { pix: PendingPix | null; card: PendingCard | null } {
  const pix = orders.find(o => o.payment?.method === 'pix' && hasValidPix(o, now));
  let card: PendingCard | null = null;
  for (const o of orders) {
    if (o.status !== 'pending_payment' || o.payment?.method !== 'card') continue;
    const checkoutUrl = safeCheckoutUrl(o.payment.checkoutUrl);
    if (checkoutUrl) {
      card = { id: o.id, totalCents: o.totalCents, checkoutUrl };
      break;
    }
  }
  return { pix: pix ? { id: pix.id, totalCents: pix.totalCents } : null, card };
}
