import type { DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';

import { guestUnitsBlock } from '@/lib/auth/guestGuard';
import { sanitizeSwaps, type ProductLookup } from '@/lib/catalog/fronhaSwap';
import { adminDb } from '@/lib/firebase/admin';
import { StockError } from '@/lib/inventory/errors';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { revalidarEstoque } from '@/lib/inventory/revalidarEstoque';
import {
  CPF_KEY_PREFIX,
  ORDER_CPF_FIELD,
  consumeCouponUse,
  couponCustomerUsage,
  customerCouponKeys,
} from '@/lib/orders/couponUsage';
import { custosRef } from '@/lib/orders/custosInternos';
import { MAX_PENDING_ORDERS_PER_USER } from '@/lib/orders/pendingLimit';
import { RESERVED_UNITS_CODE, reservedUnitsMessage, unitsOf } from '@/lib/orders/reservedUnits';
import { pendingUnitsInTx } from '@/lib/orders/reservedUnitsTx';
import type { CustosInternos } from '@/lib/orders/types';
import { computeProductsCents, validateCoupon } from '@/lib/payments/orderPricing';
import { isValidCart } from '@/lib/platform/security';
import type { getSettings } from '@/lib/settings/settings';
import { getShippingLedgerBalanceCents } from '@/lib/shipping/shippingLedger';
import { computeShippingOptions, unitWeightKg } from '@/lib/shipping/shippingPricing';
import type { Coupon, ProductVariant } from '@/types';

/*
 * Passos comuns a create-pix e create-checkout: carrinho conferido no
 * servidor, cupom, frete, teto de pedidos pendentes e a reserva de estoque
 * com a criação do pedido. Cada passo devolve a resposta de erro pronta
 * (NextResponse) ou os dados para o próximo.
 */

type Settings = Awaited<ReturnType<typeof getSettings>>;

interface CartLine {
  sku: string;
  productId: string;
  quantity: number;
  note?: string;
  swapSku?: string;
  swapQtyPerUnit?: number;
}
type VerifiedItem = CartLine & {
  unitPrice: number;
  productName: string;
  variant: ProductVariant;
  image?: string;
  swapImage?: string;
};
interface ProductInfo {
  price: number;
  name: string;
  weightKg?: number;
  active: boolean;
  category: string;
  fronhaCount?: number;
  variantSize?: string;
  colorName?: string;
  variants: ProductVariant[];
  image?: string;
}

/** Variação do produto que o SKU (productId_variantId) aponta, se ainda existe. */
function variantOf(prod: ProductInfo | undefined, productId: string, sku: string): ProductVariant | undefined {
  if (!prod || !sku.startsWith(`${productId}_`)) return undefined;
  const variantId = sku.slice(productId.length + 1);
  return prod.variants.find(v => v?.id === variantId);
}

export interface VerifiedCart {
  /** Itens com troca de fronha já conferida (base das linhas de estoque). */
  sanitizedItems: CartLine[];
  verifiedItems: VerifiedItem[];
  productMap: Record<string, ProductInfo>;
  productsCents: number;
  totalWeightKg: number;
  /** Código do cupom gravado no carrinho, se tiver formato válido. */
  cartCouponCode: string | null;
}

const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });

/** Passaria do teto de peças reservadas em pedidos não pagos (ver reservedUnits). */
class ReservedUnitsError extends Error {}

/**
 * Lê o carrinho do Firestore e confere cada item com o catálogo. Nada de
 * preço, peso, troca de fronha ou observação é aceito do cliente: o
 * carrinho é escrito direto pelo client SDK.
 */
export async function loadVerifiedCart(
  uid: string,
  decoded: DecodedIdToken,
  settings: Settings,
): Promise<NextResponse | VerifiedCart> {
  const cartSnap = await adminDb.collection('carts').doc(uid).get();
  const cartData = cartSnap.data();
  if (!cartSnap.exists || !cartData?.items?.length) {
    return NextResponse.json({ error: 'Carrinho vazio' }, { status: 400 });
  }
  const cartItems: CartLine[] = cartData.items;
  // Mesmo formato aceito em validate-coupon.
  const cartCouponCode =
    typeof cartData.couponCode === 'string' && /^[A-Z0-9_-]{1,32}$/i.test(cartData.couponCode)
      ? cartData.couponCode
      : null;
  const guestUnits = guestUnitsBlock(decoded, cartItems);
  if (guestUnits) return guestUnits;

  // Quantidade negativa passaria pela checagem de estoque e ainda
  // diminuiria o total pago (ver isValidCartQuantity).
  if (!isValidCart(cartItems)) {
    return NextResponse.json({ error: 'Carrinho inválido' }, { status: 400 });
  }

  // Inclui os produtos citados só pelo swapSku (troca de fronha em Jogo de
  // Cama): precisa deles para validar a troca, não só preço e peso.
  const swapProductIds = cartItems.map(i => i.swapSku?.split('_')[0]).filter((id): id is string => !!id);
  const productIds = Array.from(new Set([...cartItems.map(i => i.productId), ...swapProductIds]));
  const productDocs = await Promise.all(productIds.map(id => adminDb.collection('products').doc(id).get()));
  const productMap: Record<string, ProductInfo> = {};
  for (const snap of productDocs) {
    const d = snap.data();
    if (!d) continue;
    const variants = Array.isArray(d.variants) ? (d.variants as ProductVariant[]) : [];
    const images = d.images as unknown;
    productMap[snap.id] = {
      price: d.price as number,
      name: d.name as string,
      weightKg: d.weightKg as number | undefined,
      active: d.active as boolean,
      category: d.category as string,
      fronhaCount: d.fronhaCount as number | undefined,
      variantSize: variants[0]?.size,
      colorName: variants[0]?.colorName,
      variants,
      image: Array.isArray(images) && typeof images[0] === 'string' ? images[0] : undefined,
    };
  }

  const productLookup = new Map<string, ProductLookup>(
    Object.entries(productMap).map(([id, p]) => [
      id,
      {
        id,
        name: p.name,
        colorName: p.colorName,
        active: p.active,
        category: p.category,
        fronhaCount: p.fronhaCount,
        variantSize: p.variantSize,
      },
    ]),
  );
  // Só os campos que o pedido usa: o resto do item vem do client SDK. A
  // fronha trocada também precisa ser uma variação que ainda existe (o
  // estoque de uma variação removida pode sobrar, ver ProductForm).
  // A observação sai daqui gerada pelo servidor (ou removida).
  const sanitizedItems = sanitizeSwaps(
    cartItems.map(ci => {
      const { sku, productId, quantity, swapSku, swapQtyPerUnit, note } = ci;
      const swapOk = !!swapSku && !!variantOf(productMap[swapSku.split('_')[0]], swapSku.split('_')[0], swapSku);
      return {
        sku,
        productId,
        quantity,
        ...(note !== undefined ? { note } : {}),
        ...(swapOk ? { swapSku, swapQtyPerUnit } : {}),
      };
    }),
    productLookup,
  );

  let verifiedItems: VerifiedItem[];
  try {
    verifiedItems = sanitizedItems.map(ci => {
      const prod = productMap[ci.productId];
      // Excluído do catálogo depois de ir para o carrinho.
      if (!prod) {
        throw new StockError(
          'Um dos produtos do seu carrinho não existe mais. Remova-o do carrinho e tente novamente.',
        );
      }
      // Desativado pela loja: não está mais à venda.
      if (!prod.active) {
        throw new StockError(`"${prod.name}" não está mais disponível. Remova do carrinho e tente novamente.`);
      }
      // Preço zerado ou inválido no cadastro: não vende de graça.
      if (!Number.isFinite(prod.price) || prod.price <= 0) {
        throw new StockError(`"${prod.name}" está sem preço no momento. Remova do carrinho e tente mais tarde.`);
      }
      // Sem isso dava para pagar o preço de um produto e reservar o
      // estoque de outro.
      if (!ci.sku.startsWith(`${ci.productId}_`)) {
        throw new StockError('Um item do seu carrinho está inválido. Remova-o e adicione de novo.');
      }
      // Variação removida do produto: o documento de estoque dela pode ter
      // ficado (exclusão falha com reserva pendente) e venderia uma opção
      // que não existe mais. A variação gravada no pedido (tamanho, cor e
      // tecido que a equipe separa) também vem daqui, não do carrinho.
      const variant = variantOf(prod, ci.productId, ci.sku);
      if (!variant) {
        throw new StockError(
          `"${prod.name}" nesta opção não está mais disponível. Remova do carrinho e tente novamente.`,
        );
      }
      const swapImage = ci.swapSku ? productMap[ci.swapSku.split('_')[0]]?.image : undefined;
      return {
        ...ci,
        unitPrice: prod.price,
        productName: prod.name,
        variant,
        ...(prod.image ? { image: prod.image } : {}),
        ...(swapImage ? { swapImage } : {}),
      };
    });
  } catch (err) {
    if (err instanceof StockError) return conflict(err.message);
    throw err;
  }

  const productsCents = computeProductsCents(
    verifiedItems.map(i => ({ unitPrice: i.unitPrice, quantity: i.quantity })),
  );
  if (productsCents <= 0) {
    return NextResponse.json({ error: 'Valor inválido' }, { status: 400 });
  }
  const totalWeightKg = cartItems.reduce(
    (s, ci) => s + unitWeightKg(productMap[ci.productId]?.weightKg, settings.defaultItemWeightKg) * ci.quantity,
    0,
  );

  return { sanitizedItems, verifiedItems, productMap, productsCents, totalWeightKg, cartCouponCode };
}

/**
 * couponKeys: CPF do cliente (HMAC) que soma o uso, ver customerCouponKeys.
 * needsCpf: cupom limitado por cliente sem CPF no perfil (o pedido para).
 */
interface CouponQuote {
  couponDiscountCents: number;
  couponCode: string | null;
  couponPaidBefore: boolean;
  couponKeys?: string[];
  needsCpf?: true;
}

/** Cupom de primeira compra ou com limite por cliente: conta pelo CPF. */
export const couponLimitedPerCustomer = (c: Pick<Coupon, 'firstPurchaseOnly' | 'maxUsesPerCustomer'>) =>
  !!c.firstPurchaseOnly || (c.maxUsesPerCustomer != null && c.maxUsesPerCustomer > 0);

/**
 * Só calcula o desconto. O uso do cupom é gasto (com nova checagem) na
 * transação da reserva, em reserveStockAndCreateOrder: saídas antecipadas
 * (pedido repetido, limite de pendentes, sem estoque) não gastam um uso, e
 * pedidos simultâneos não passam do limite.
 */
export async function quoteCartCoupon(code: string | null, uid: string, productsCents: number): Promise<CouponQuote> {
  const none: CouponQuote = { couponDiscountCents: 0, couponCode: null, couponPaidBefore: false };
  if (!code) return none;
  try {
    const couponKeys = await customerCouponKeys(uid);
    const [couponSnap, usage] = await Promise.all([
      adminDb.collection('coupons').doc(code).get(),
      couponCustomerUsage(code, uid, undefined, undefined, couponKeys),
    ]);
    const couponPaidBefore = usage.hasPaidOrder;
    if (!couponSnap.exists) return { ...none, couponPaidBefore };
    const coupon = couponSnap.data() as Coupon;
    const result = validateCoupon(coupon, productsCents, new Date(), usage);
    // Sem o CPF no perfil o uso não somaria no CPF: bastava apagar o perfil
    // (ou uma conta de convidado nova) para usar de novo. O checkout grava o
    // CPF antes de cobrar, então só quem chama a API direto cai aqui.
    if (
      result.valid &&
      result.discountCents > 0 &&
      process.env.PII_ENCRYPTION_KEY &&
      couponLimitedPerCustomer(coupon) &&
      !couponKeys.some(k => k.startsWith(CPF_KEY_PREFIX))
    ) {
      return { ...none, couponPaidBefore, needsCpf: true };
    }
    return result.valid && result.discountCents > 0
      ? { couponDiscountCents: result.discountCents, couponCode: code, couponPaidBefore, couponKeys }
      : { ...none, couponPaidBefore };
  } catch {
    return none;
  }
}

type ShippingResult = Awaited<ReturnType<typeof computeShippingOptions>>;
interface ChosenShipping {
  matchedShipping: ShippingResult['options'][number];
  uberSandbox: ShippingResult['uberSandbox'];
}

/**
 * Frete recalculado do zero (mesma conta de /api/shipping/quote). Do
 * cliente só vale QUAL transportadora ele escolheu, e só se ela aparece na
 * lista recém-calculada: preço 0 mandado pela API não passa.
 */
export async function chooseShipping(
  cep: string,
  carrier: string,
  settings: Settings,
  cart: VerifiedCart,
  couponDiscountCents: number,
): Promise<NextResponse | ChosenShipping> {
  const ledgerBalanceCents = await getShippingLedgerBalanceCents();
  // Frete grátis conta os produtos menos o cupom (o seguro segue com o valor cheio).
  const result = await computeShippingOptions(
    cep,
    settings,
    cart.productsCents,
    cart.totalWeightKg,
    ledgerBalanceCents,
    cart.productsCents - couponDiscountCents,
  );
  const matchedShipping = result.options.find(o => o.carrier === carrier);
  if (!matchedShipping) {
    return NextResponse.json(
      { error: 'Opção de frete indisponível para este endereço. Recalcule o frete e tente novamente.' },
      { status: 400 },
    );
  }
  return { matchedShipping, uberSandbox: result.uberSandbox };
}

/**
 * Campos de entrega do pedido, iguais nos dois meios de pagamento. O custo
 * real do frete não entra aqui: o cliente lê o pedido, e o custo vai para o
 * documento de custos (custosDoFrete). O quoteId da Uber vence em minutos e
 * o despacho sempre recota, então não é guardado.
 */
export function deliveryFields({ matchedShipping: s, uberSandbox }: ChosenShipping) {
  return {
    delivery: {
      carrier: s.carrier,
      label: s.label,
      priceCents: s.priceCents,
      estimatedDays: s.estimatedDays,
      ...(s.transitDays !== undefined ? { transitDays: s.transitDays } : {}),
      uberSandbox,
    },
    selectedShipping: {
      carrier: s.carrier,
      label: s.label,
      priceCents: s.priceCents,
      estimatedDays: s.estimatedDays,
    },
  };
}

/** Custo real do frete escolhido (mesmo com frete grátis), só para a equipe. */
export function custosDoFrete({ matchedShipping: s }: ChosenShipping): CustosInternos {
  return { realPriceCents: s.realPriceCents ?? s.priceCents };
}

/**
 * Carrinho conferido, cupom e frete escolhido: os três passos que
 * create-pix e create-checkout fazem antes de calcular o total.
 */
export async function quoteOrder(
  uid: string,
  decoded: DecodedIdToken,
  settings: Settings,
  cep: string,
  carrier: string,
): Promise<NextResponse | { cart: VerifiedCart; coupon: CouponQuote; shippingChoice: ChosenShipping }> {
  const cart = await loadVerifiedCart(uid, decoded, settings);
  if (cart instanceof NextResponse) return cart;
  const coupon = await quoteCartCoupon(cart.cartCouponCode, uid, cart.productsCents);
  if (coupon.needsCpf) {
    return NextResponse.json(
      { error: 'Informe o seu CPF para usar este cupom.', code: 'COUPON_NEEDS_CPF' },
      { status: 400 },
    );
  }
  const shippingChoice = await chooseShipping(cep, carrier, settings, cart, coupon.couponDiscountCents);
  if (shippingChoice instanceof NextResponse) return shippingChoice;
  return { cart, coupon, shippingChoice };
}

/**
 * Pedido do mesmo cliente e meio de pagamento criado nos últimos 2 minutos
 * e ainda aguardando pagamento: duplo clique ou duas abas. Sem isso, cada
 * clique criava um pedido e reservava o estoque do mesmo carrinho até o
 * cron de expiração rodar. Quem chama confere se o valor é o mesmo.
 */
export async function recentPendingOrder(uid: string, method: 'pix' | 'card') {
  const snap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', '==', 'pending_payment')
    .where('payment.method', '==', method)
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get();
  const doc = snap.docs[0];
  const recentCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  return doc && doc.data().createdAt > recentCutoff ? { id: doc.id, data: doc.data() } : null;
}

/**
 * Teto de pedidos aguardando pagamento por cliente. Cada um reserva estoque
 * até pagar ou expirar (48h): sem teto, uma conta segura o estoque inteiro
 * da loja sem pagar. Cliente real tem 1, no máximo 2.
 */
export async function pendingLimitResponse(uid: string): Promise<NextResponse | null> {
  const pendingSnap = await adminDb
    .collection('orders')
    .where('userId', '==', uid)
    .where('status', '==', 'pending_payment')
    .limit(MAX_PENDING_ORDERS_PER_USER)
    .get();
  return pendingSnap.size >= MAX_PENDING_ORDERS_PER_USER
    ? conflict('Você já tem pedidos aguardando pagamento. Conclua ou cancele um deles para criar outro.')
    : null;
}

/**
 * HMAC do CPF do perfil para gravar no pedido (ORDER_CPF_FIELD): a compra
 * continua achada pelo CPF na checagem de primeira compra mesmo se o
 * perfil sumir (conta excluída, convidado juntado a outra conta). Reusa a
 * chave cpf_ do cupom quando já veio; sem CPF ou sem chave de PII, nada.
 */
export async function orderCpfHash(uid: string, couponKeys: string[] = []): Promise<string | null> {
  const keys = couponKeys.length ? couponKeys : await customerCouponKeys(uid);
  const key = keys.find(k => k.startsWith(CPF_KEY_PREFIX) && k.length > CPF_KEY_PREFIX.length);
  return key ? key.slice(CPF_KEY_PREFIX.length) : null;
}

/**
 * Confere e reserva o estoque, gasta o uso do cupom e grava o pedido numa
 * transação só. Juntos, dois pedidos simultâneos não levam a mesma última
 * unidade, e uma falha no meio não deixa estoque reservado sem pedido.
 * expandStockLines soma a fronha trocada (Jogo de Cama) às linhas normais.
 * O teto de peças reservadas por cliente (conta e CPF) é conferido aqui
 * também: dois pedidos ao mesmo tempo não passam dele juntos.
 */
export async function reserveStockAndCreateOrder(opts: {
  uid: string;
  cart: VerifiedCart;
  coupon: CouponQuote;
  orderRef: DocumentReference;
  order: Record<string, unknown>;
  /** Custos internos do pedido (orders/{id}/interno/custos), gravados junto. */
  custos?: CustosInternos;
  /** Teto de peças em pedidos não pagos por cliente (maxReservedUnits das configurações). */
  maxReservedUnits: number;
}): Promise<NextResponse | null> {
  const {
    uid,
    cart,
    coupon: { couponCode, couponDiscountCents, couponPaidBefore, couponKeys = [] },
    orderRef,
    order,
    custos,
    maxReservedUnits,
  } = opts;
  const stockLines = expandStockLines(cart.sanitizedItems);
  // Peças que o cliente vê no carrinho (a fronha trocada vem junto do jogo).
  const newUnits = unitsOf(cart.sanitizedItems);
  const nameOf = (i: number) => cart.productMap[stockLines[i].productId]?.name;
  // O ID do documento de estoque é o próprio SKU (produtos importados por
  // CSV não têm o campo `sku`).
  const invRefs = stockLines.map(line => adminDb.collection('inventory').doc(line.sku));
  // Sem documento de estoque = indisponível, como a página do produto mostra.
  const [firstSnaps, cpfHash] = await Promise.all([
    Promise.all(invRefs.map(ref => ref.get())),
    orderCpfHash(uid, couponKeys),
  ]);
  const missing = firstSnaps.findIndex(snap => !snap.exists);
  if (missing >= 0) {
    return conflict(
      `"${nameOf(missing) ?? 'Um item'}" nesta opção não está mais disponível. Remova do carrinho e tente novamente.`,
    );
  }

  try {
    await adminDb.runTransaction(async tx => {
      // Firestore exige todas as leituras antes de qualquer escrita.
      const invSnaps = await Promise.all(invRefs.map(ref => tx.get(ref)));
      const couponRef = couponCode ? adminDb.collection('coupons').doc(couponCode) : null;
      const couponSnap = couponRef ? await tx.get(couponRef) : null;
      // Uso deste cliente (conta e CPF) lido na mesma transação:
      // dois pedidos ao mesmo tempo, mesmo de contas diferentes da mesma
      // pessoa, não passam do limite por cliente.
      const usage = couponCode
        ? await couponCustomerUsage(couponCode, uid, tx, couponPaidBefore, couponKeys)
        : undefined;
      if (couponRef) {
        const result = couponSnap?.exists
          ? validateCoupon(couponSnap.data() as Coupon, cart.productsCents, new Date(), usage)
          : { valid: false, discountCents: 0 };
        if (!result.valid || result.discountCents !== couponDiscountCents) {
          throw new StockError('O cupom aplicado não está mais disponível. Atualize o carrinho e tente novamente.');
        }
      }
      const pending = await pendingUnitsInTx(tx, uid, [cpfHash]);
      if (pending.units + newUnits > maxReservedUnits) {
        throw new ReservedUnitsError(
          reservedUnitsMessage(maxReservedUnits, pending.units, newUnits, pending.otherAccountUnits),
        );
      }
      invSnaps.forEach((snap, i) => {
        // Apagado entre a primeira leitura e a transação.
        if (!snap.exists) {
          throw new StockError(
            `"${nameOf(i) ?? 'Um item'}" nesta opção não está mais disponível. Remova do carrinho e tente novamente.`,
          );
        }
        const inv = snap.data()!;
        const available = (inv.quantity ?? 0) - (inv.reserved ?? 0);
        if (available < stockLines[i].quantity) {
          throw new StockError(
            `"${nameOf(i) ?? stockLines[i].sku}" não tem estoque suficiente. Disponível: ${available}`,
          );
        }
      });
      invRefs.forEach((ref, i) =>
        tx.update(ref, {
          reserved: FieldValue.increment(stockLines[i].quantity),
          updatedAt: FieldValue.serverTimestamp(),
        }),
      );
      pending.lock();
      if (couponCode) consumeCouponUse(tx, couponCode, uid, couponKeys);
      tx.set(orderRef, cpfHash ? { ...order, [ORDER_CPF_FIELD]: cpfHash } : order);
      if (custos) tx.set(custosRef(orderRef), custos);
    });
  } catch (err) {
    if (err instanceof StockError) return conflict(err.message);
    if (err instanceof ReservedUnitsError) {
      return NextResponse.json({ error: err.message, code: RESERVED_UNITS_CODE }, { status: 409 });
    }
    throw err;
  }
  revalidarEstoque(stockLines.map(l => l.productId));
  return null;
}
