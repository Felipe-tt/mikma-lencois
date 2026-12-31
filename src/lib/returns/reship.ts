/**
 * Peça nova da troca: o que o cliente escolheu no lugar, quanto custa a
 * diferença e o frete do novo envio.
 *
 * Regras da loja (política de trocas):
 *  - a volta das peças é sempre por conta da loja;
 *  - troca sem defeito: o frete do novo envio é do cliente;
 *  - defeito: a loja paga tudo;
 *  - peça nova mais cara: o cliente paga a diferença (junto com o frete);
 *  - mais barata: a diferença abate o frete e o que sobrar volta por PIX.
 */
import { adminDb } from '@/lib/firebase/admin';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { computeShippingOptions, unitWeightKg } from '@/lib/shipping/shippingPricing';
import type { OrderItem, ProductVariant } from '@/types';

export const OFF_SALE = 'Uma das peças escolhidas não está mais à venda.';

interface ChosenItem {
  productId: string;
  variantId: string;
  quantity: number;
}

/** Saldo da troca: positivo, o cliente paga; negativo, a loja devolve. */
export function exchangeBalance(returnedCents: number, newCents: number, shippingCents: number): number {
  return newCents - returnedCents + shippingCents;
}

const sumItems = (items: Array<{ unitPrice: number; quantity: number }>) =>
  items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

/** Confere as peças novas no catálogo (ativas, variante existe) e monta os itens do pedido. */
async function resolveNewItems(
  newItems: ChosenItem[],
  defaultWeightKg?: number,
): Promise<{ ok: true; items: OrderItem[]; pesoKg: number } | { ok: false; error: string }> {
  const ids = [...new Set(newItems.map(n => n.productId))];
  const snaps = await Promise.all(ids.map(id => adminDb.collection('products').doc(id).get()));
  const prods = new Map(
    snaps
      .filter(s => s.exists)
      .map(s => [
        s.id,
        s.data() as {
          name: string;
          price: number;
          active?: boolean;
          weightKg?: number;
          images?: string[];
          variants?: ProductVariant[];
        },
      ]),
  );
  const items: OrderItem[] = [];
  let weightKg = 0;
  for (const n of newItems) {
    const p = prods.get(n.productId);
    if (!p || p.active === false) return { ok: false, error: OFF_SALE };
    const variant = p.variants?.find(v => v.id === n.variantId);
    if (!variant) return { ok: false, error: 'Escolha o tamanho e a cor da peça nova.' };
    items.push({
      productId: n.productId,
      productName: p.name,
      sku: `${n.productId}_${variant.id}`,
      variant,
      quantity: n.quantity,
      unitPrice: p.price,
      ...(p.images?.[0] ? { image: p.images[0] } : {}),
    });
    // Mesmo peso do checkout: o do cadastro, senão o padrão das Configurações.
    weightKg += unitWeightKg(p.weightKg, defaultWeightKg) * n.quantity;
  }
  return { ok: true, items, pesoKg: weightKg };
}

export interface ReshipShipping {
  carrier: string;
  label: string;
  priceCents: number;
  realPriceCents: number;
  estimatedDays: number;
  uberSandbox: boolean;
}

/**
 * Frete do novo envio até o endereço do pedido, pelo mesmo jeito que o
 * pedido chegou (se ainda estiver disponível), senão o mais barato. Sem
 * frete grátis: troca não conta para o mínimo do frete grátis.
 */
async function quoteReship(
  cep: string,
  carrierOriginal: string | undefined,
  newCents: number,
  weightKg: number,
  settings: StoreSettings,
): Promise<ReshipShipping | null> {
  const r = await computeShippingOptions(cep, settings, newCents, weightKg, undefined, 0);
  const ok = r.options.filter(o => o.available && o.carrier !== 'pickup');
  const chosen = ok.find(o => o.carrier === carrierOriginal) ?? [...ok].sort((a, b) => a.priceCents - b.priceCents)[0];
  if (!chosen) return null;
  return {
    carrier: chosen.carrier,
    label: chosen.label,
    priceCents: chosen.priceCents,
    realPriceCents: chosen.realPriceCents ?? chosen.priceCents,
    estimatedDays: chosen.estimatedDays,
    uberSandbox: r.uberSandbox,
  };
}

interface ExchangeCalc {
  novos: OrderItem[];
  frete: ReshipShipping;
  /** O que o cliente paga de frete (0 em defeito). */
  freteCents: number;
  diferencaCents: number;
  saldoCents: number;
}

interface ExchangeOrder {
  address?: { cep?: string } | null;
  delivery?: { carrier?: string | null; priceCents?: number | null } | null;
  items?: Array<{ unitPrice: number; quantity: number }>;
  productsCents?: number;
  discountCents?: number;
  totalCents?: number;
  shippingCents?: number;
  payment?: unknown;
  /** Pedido da peça nova de uma troca (painel/trocas/[returnId]/reenvio). */
  troca?: { returnId?: string; origemOrderId?: string; creditoPagoCents?: number } | null;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Quanto o cliente pagou de verdade pelas peças devolvidas: o preço cheio
 * com o desconto do pedido (cupom, PIX) distribuído, sem frete nem taxa do
 * cartão. No pedido da peça nova de uma troca, as peças devolvidas entram
 * como desconto, mas foram pagas no pedido anterior: o crédito pago
 * (troca.creditoPagoCents) volta a contar como pago. Nunca passa do preço
 * cheio das peças nem do que o cliente pagou no total (teto do #903).
 */
function paidForPieces(order: ExchangeOrder, returnedCents: number): number {
  const subtotal = num(order.productsCents) ? order.productsCents : sumItems(order.items ?? []);
  if (subtotal <= 0 || returnedCents <= 0) return 0;
  const credit = num(order.troca?.creditoPagoCents) ? Math.max(0, order.troca.creditoPagoCents) : 0;
  const paid =
    credit +
    (num(order.discountCents)
      ? subtotal - order.discountCents
      : (order.totalCents ?? 0) -
        (order.delivery?.priceCents ?? order.shippingCents ?? 0) -
        ((order.payment as { cardFeeCents?: number } | null | undefined)?.cardFeeCents ?? 0));
  const factor = Math.min(1, Math.max(0, paid) / subtotal);
  return Math.min(returnedCents, Math.round(returnedCents * factor));
}

/**
 * Crédito da troca que o cliente pagou de verdade: o que ele pagou pelas
 * peças devolvidas no pedido anterior, menos o que voltou em dinheiro.
 * Vai para o pedido da peça nova (troca.creditoPagoCents), para uma troca
 * dessa peça depois contar o que foi pago, e não só o PIX da diferença.
 */
export function exchangePaidCredit(original: ExchangeOrder, returnedCents: number, balanceCents: number): number {
  return Math.max(0, paidForPieces(original, returnedCents) - Math.max(0, -balanceCents));
}

/**
 * Pedido de troca criado antes de troca.creditoPagoCents existir: calcula
 * pela troca e pelo pedido de origem. Fora isso, o pedido como está.
 */
export async function withExchangeCredit<T extends Pick<ExchangeOrder, 'troca'>>(order: T): Promise<T> {
  const t = order.troca;
  if (!t || num(t.creditoPagoCents) || !t.returnId || !t.origemOrderId) return order;
  const [ret, originSnap] = await Promise.all([
    adminDb.collection('returns').doc(t.returnId).get(),
    adminDb.collection('orders').doc(t.origemOrderId).get(),
  ]);
  const o = originSnap.data() as ExchangeOrder | undefined;
  const r = ret.data() as { items?: Array<{ sku: string; quantity: number }>; saldoCents?: number } | undefined;
  if (!o || !r?.items) return order;
  const prices = (o.items ?? []) as Array<{ sku?: string; unitPrice: number }>;
  const returnedCents = r.items.reduce(
    (s, i) => s + (prices.find(b => b.sku === i.sku)?.unitPrice ?? 0) * i.quantity,
    0,
  );
  return { ...order, troca: { ...t, creditoPagoCents: exchangePaidCredit(o, returnedCents, r.saldoCents ?? 0) } };
}

/**
 * Grava o crédito no pedido de troca antigo que não tem: a tela do painel
 * mostra o valor a devolver lendo só o pedido.
 */
export async function saveExchangeCredit(orderId: string, order: Pick<ExchangeOrder, 'troca'>): Promise<void> {
  if (!order.troca || num(order.troca.creditoPagoCents)) return;
  const credit = (await withExchangeCredit(order)).troca?.creditoPagoCents;
  if (num(credit)) await adminDb.collection('orders').doc(orderId).update({ 'troca.creditoPagoCents': credit });
}

/** Tudo da peça nova de uma vez: itens, frete e saldo. */
export async function calculateExchange(
  order: ExchangeOrder,
  returned: Array<{ unitPrice: number; quantity: number }>,
  chosenItems: ChosenItem[],
  defect: boolean,
  settings: StoreSettings,
): Promise<{ ok: true; calculo: ExchangeCalc } | { ok: false; error: string }> {
  const r = await resolveNewItems(chosenItems, settings.defaultItemWeightKg);
  if (!r.ok) return r;
  const newCents = sumItems(r.items);
  const shipping = await quoteReship(
    order.address?.cep ?? '',
    order.delivery?.carrier ?? undefined,
    newCents,
    r.pesoKg,
    settings,
  );
  if (!shipping) {
    return { ok: false, error: 'Não conseguimos calcular o frete do novo envio agora. Tente de novo em instantes.' };
  }
  const shippingCents = defect ? 0 : shipping.priceCents;
  const returnedCents = sumItems(returned);
  let balanceCents = exchangeBalance(returnedCents, newCents, shippingCents);
  // O que volta em dinheiro não passa do que o cliente pagou pelas peças
  // devolvidas. Pelo preço cheio, quem comprou com cupom de 50% e trocou
  // por uma peça barata recebia de volta mais do que pagou por elas.
  if (balanceCents < 0) {
    const maxRefund = Math.max(
      0,
      paidForPieces(await withExchangeCredit(order), returnedCents) - newCents - shippingCents,
    );
    balanceCents = -Math.min(-balanceCents, maxRefund);
  }
  // Diferença coerente com o saldo (diferença + frete = saldo).
  const differenceCents = balanceCents - shippingCents;
  return {
    ok: true,
    calculo: {
      novos: r.items,
      frete: shipping,
      freteCents: shippingCents,
      diferencaCents: differenceCents,
      saldoCents: balanceCents,
    },
  };
}
