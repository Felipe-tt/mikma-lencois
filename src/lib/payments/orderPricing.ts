/**
 * Cálculo de preço do pedido, PIX, cartão e cupons.
 *
 * Extraído das rotas /api/payment/create-pix, /api/payment/create-checkout e
 * /api/checkout/validate-coupon, que antes reimplementavam essa mesma conta
 * cada uma do seu jeito (risco real: as três podiam divergir sutilmente e
 * cobrar valores diferentes pro mesmo pedido). Agora é uma fonte só, testada.
 *
 * Tudo aqui é puro, sem Firestore, sem fetch, sem side-effect. Os valores já
 * chegam prontos (é a rota que busca no Firestore e chama essas funções).
 */
import { cardFeeFor, type PublicCardFees } from '@/lib/payments/gatewayFees';
import { formatCurrency } from '@/lib/utils/format';

export interface CouponLike {
  active: boolean;
  type: 'percent' | 'fixed';
  value: number; // percent: 0-100 · fixed: centavos
  expiresAt?: CouponExpiry;
  maxUses?: number | null;
  usedCount?: number;
  minOrderCents?: number | null;
  /** Quantas vezes o mesmo cliente pode usar. Vazio: sem limite por cliente. */
  maxUsesPerCustomer?: number | null;
  /** Só vale na primeira compra paga do cliente (e uma vez só). */
  firstPurchaseOnly?: boolean;
}

/** O que o cliente já fez com o cupom (lido no servidor, nunca do cliente). */
export interface CouponCustomerUsage {
  /** Usos deste cliente em pedidos ainda válidos. */
  uses: number;
  /** O cliente já tem algum pedido pago. */
  hasPaidOrder: boolean;
  /** Os usos que passam do limite vêm de outra conta com o mesmo CPF. */
  usesFromOtherAccount?: boolean;
}

interface CouponResult {
  valid: boolean;
  /** Motivo em português, pronto pra mostrar ao cliente, quando valid=false */
  reason?: string;
  discountCents: number;
}

/** Soma preço unitário × quantidade de cada item, o "subtotal" antes de qualquer desconto/frete. */
export function computeProductsCents(items: Array<{ unitPrice: number; quantity: number }>): number {
  return items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
}

/** Validade do cupom como veio do banco: texto, Date ou Timestamp do Firestore. */
export type CouponExpiry = string | Date | { toDate(): Date } | { seconds: number } | null | undefined;

/**
 * Fim da validade do cupom. Só a data (cupons antigos, "2026-12-24") vale
 * até o fim do dia em Brasília: lida como meia-noite UTC, o cupom parava às
 * 21h da véspera. Aceita Date e Timestamp do Firestore (toDate ou seconds).
 * null quando não dá para ler.
 */
export function couponExpiryDate(expiresAt: unknown): Date | null {
  let d: Date | null = null;
  if (typeof expiresAt === 'string') {
    d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ? `${expiresAt}T23:59:59.999-03:00` : expiresAt);
  } else if (expiresAt instanceof Date) {
    d = expiresAt;
  } else if (expiresAt && typeof expiresAt === 'object') {
    const o = expiresAt as { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown };
    if (typeof o.toDate === 'function') {
      const v: unknown = (o.toDate as () => unknown).call(expiresAt);
      d = v instanceof Date ? v : null;
    } else if (typeof o.seconds === 'number') {
      d = new Date(o.seconds * 1000 + (typeof o.nanoseconds === 'number' ? o.nanoseconds / 1e6 : 0));
    }
  }
  return d && Number.isFinite(d.getTime()) ? d : null;
}

/** Cupom vencido? Validade que não dá para ler conta como vencida. */
export function couponExpired(expiresAt: CouponExpiry, now: Date = new Date()): boolean {
  const end = couponExpiryDate(expiresAt);
  return !end || end.getTime() <= now.getTime();
}

/**
 * Valida um cupom e calcula o desconto em centavos, se válido.
 * Mesma regra nas três rotas que usam cupom: ativo, não expirado, dentro do
 * limite de usos (no total e por cliente), primeira compra quando o cupom
 * pede, e o pedido bate o mínimo exigido (quando houver). Sem `usage`, as
 * regras por cliente não são checadas (ex.: frete calculado sem login).
 */
export function validateCoupon(
  coupon: CouponLike,
  productsCents: number,
  now: Date = new Date(),
  usage?: CouponCustomerUsage,
): CouponResult {
  if (!coupon.active) return { valid: false, reason: 'Cupom inativo', discountCents: 0 };
  // Cadastro com valor vazio ou tipo estranho dava desconto NaN, e o NaN
  // seguia para o total do pedido.
  if ((coupon.type !== 'percent' && coupon.type !== 'fixed') || !Number.isFinite(coupon.value) || coupon.value <= 0) {
    return { valid: false, reason: 'Cupom indisponível', discountCents: 0 };
  }
  if (coupon.expiresAt && couponExpired(coupon.expiresAt, now)) {
    return { valid: false, reason: 'Cupom expirado', discountCents: 0 };
  }
  if (coupon.maxUses != null && (coupon.usedCount ?? 0) >= coupon.maxUses) {
    return { valid: false, reason: 'Cupom esgotado', discountCents: 0 };
  }
  // Uso que veio de outra conta com o mesmo CPF: não é "você já usou".
  const usedElsewhere =
    'Este cupom já atingiu o limite de uso para este cadastro. Se não reconhece, fale com a gente pelo WhatsApp.';
  if (
    usage &&
    coupon.maxUsesPerCustomer != null &&
    coupon.maxUsesPerCustomer > 0 &&
    usage.uses >= coupon.maxUsesPerCustomer
  ) {
    if (usage.usesFromOtherAccount) return { valid: false, reason: usedElsewhere, discountCents: 0 };
    return {
      valid: false,
      reason:
        coupon.maxUsesPerCustomer === 1
          ? 'Você já usou este cupom'
          : `Você já usou este cupom ${coupon.maxUsesPerCustomer} vezes`,
      discountCents: 0,
    };
  }
  // Primeira compra vale uma vez: com um pedido em aberto já usando o cupom,
  // um segundo pedido ainda não pago passava, e os dois saíam com desconto.
  if (usage && coupon.firstPurchaseOnly && usage.uses > 0) {
    return {
      valid: false,
      reason: usage.usesFromOtherAccount ? usedElsewhere : 'Você já usou este cupom',
      discountCents: 0,
    };
  }
  if (usage && coupon.firstPurchaseOnly && usage.hasPaidOrder) {
    return { valid: false, reason: 'Este cupom vale só na primeira compra', discountCents: 0 };
  }
  if (coupon.minOrderCents != null && productsCents < coupon.minOrderCents) {
    return { valid: false, reason: `Pedido mínimo de ${formatCurrency(coupon.minOrderCents)}`, discountCents: 0 };
  }
  const raw = Math.round(coupon.type === 'percent' ? (productsCents * coupon.value) / 100 : coupon.value);
  // Desconto nunca passa do valor dos produtos: cupom de valor fixo maior
  // que o carrinho abatia também o frete (que a loja paga de verdade).
  const discountCents = Math.max(0, Math.min(raw, productsCents));
  return { valid: true, discountCents };
}

/**
 * Desconto automático por pagar em PIX, só se o subtotal bater o piso
 * configurado. Somado ao cupom, nunca passa do valor dos produtos (senão
 * abatia o frete, que a loja paga de verdade).
 */
export function computePixDiscountCents(
  productsCents: number,
  settings: { pixDiscountThresholdCents: number; pixDiscountPct: number },
  couponDiscountCents = 0,
): number {
  if (settings.pixDiscountThresholdCents <= 0) return 0;
  if (productsCents < settings.pixDiscountThresholdCents) return 0;
  const raw = Math.round(productsCents * (settings.pixDiscountPct / 100));
  return Math.max(0, Math.min(raw, productsCents - couponDiscountCents));
}

/** Total final de um pedido pago via PIX. Descontos nunca abatem o frete. */
export function computePixTotalCents(args: {
  productsCents: number;
  pixDiscountCents: number;
  couponDiscountCents: number;
  shippingCents: number;
}): number {
  const { productsCents, pixDiscountCents, couponDiscountCents, shippingCents } = args;
  const discount = Math.min(productsCents, pixDiscountCents + couponDiscountCents);
  return Math.max(0, productsCents - discount + shippingCents);
}

/**
 * Total de um pedido no cartão com a taxa da AbacatePay por cima: tirando a
 * taxa (percentual sobre o total + fixo), sobra produtos - cupom + frete.
 * Assim a loja recebe o mesmo que receberia sem a taxa.
 */
export function computeCardTotalCents(args: {
  productsCents: number;
  couponDiscountCents: number;
  shippingCents: number;
  cardFee?: { fixedCents: number; rate: number };
}): number {
  const { productsCents, couponDiscountCents, shippingCents, cardFee } = args;
  const base = Math.max(0, productsCents - couponDiscountCents + shippingCents);
  if (!cardFee || (cardFee.fixedCents <= 0 && cardFee.rate <= 0) || base === 0) return base;
  const rate = Math.min(0.5, Math.max(0, cardFee.rate));
  const fixed = Math.max(0, cardFee.fixedCents);
  // Sobe centavo a centavo se a taxa arredondada para cima comer o troco:
  // o que sobra para a loja nunca fica abaixo do pedido.
  let total = Math.ceil((base + fixed) / (1 - rate) - 1e-9);
  while (total - Math.ceil(total * rate - 1e-9) - fixed < base) total++;
  return total;
}

/** Até quantas parcelas o cartão é sem juros (mesmo total que à vista). */
export const NO_INTEREST_INSTALLMENTS = 3;

interface CardArgs {
  productsCents: number;
  couponDiscountCents: number;
  shippingCents: number;
}

/** Parcelas sem juros que este pedido pode ter (1 quando não parcela). */
export function noInterestInstallments(args: CardArgs): number {
  return Math.min(NO_INTEREST_INSTALLMENTS, maxInstallments(computeCardTotalCents(args)));
}

/**
 * Total cobrado no cartão em n parcelas. A loja nunca recebe menos que
 * produtos - cupom + frete, e o "sem juros" é de verdade (CDC art. 31 e 37):
 * - até 3x o total é um só, o da maior taxa entre 1x e 3x (a AbacatePay
 *   cobra mais por parcela; em 1x a loja só recebe um pouco a mais);
 * - de 4x em diante, só a taxa daquela parcela, nunca abaixo do preço sem
 *   juros. A diferença aparece como juros, com o total e a taxa ao mês.
 */
export function cardInstallmentTotalCents(args: CardArgs, n: number, fees?: Partial<PublicCardFees>): number {
  const gross = (k: number) => computeCardTotalCents({ ...args, cardFee: cardFeeFor(fees, k) });
  const noInterest = noInterestInstallments(args);
  let price = 0;
  for (let k = 1; k <= noInterest; k++) price = Math.max(price, gross(k));
  return n <= noInterest ? price : Math.max(price, gross(n));
}

/** Cartão só a partir deste valor, mesmo que o painel configure menos. */
const CARD_MIN_CENTS = 10_000;
const MAX_INSTALLMENTS = 8;
/** Cada parcela tem pelo menos este valor (sobre o preço à vista). */
const MIN_INSTALLMENT_CENTS = 10_000;

/**
 * Valor mínimo do pedido para pagar com cartão: o do painel
 * (creditMinOrderCents), nunca abaixo de R$ 100. Comparado com o valor à
 * vista no cartão (produtos - cupom + frete), no checkout e no servidor.
 */
export function cardMinCents(settingCents?: number | null): number {
  return Math.max(CARD_MIN_CENTS, settingCents ?? 0);
}

/** Máximo de parcelas para um valor à vista: até 8x, parcela mínima de R$ 100. */
export function maxInstallments(baseCents: number): number {
  return Math.max(1, Math.min(MAX_INSTALLMENTS, Math.floor(baseCents / MIN_INSTALLMENT_CENTS)));
}

/**
 * "Até Nx de R$ X sem juros" para um valor (produto, carrinho): o mesmo
 * total que o checkout cobra. n = 1 quando não há parcelamento.
 */
export function interestFreeHint(
  baseCents: number,
  fees?: Partial<PublicCardFees>,
): { n: number; perCents: number; totalCents: number } {
  const args = { productsCents: baseCents, couponDiscountCents: 0, shippingCents: 0 };
  const n = noInterestInstallments(args);
  const total = cardInstallmentTotalCents(args, n, fees);
  return { n, perCents: Math.round(total / n), totalCents: total };
}

/**
 * Preço anunciado de uma unidade: o total no cartão, o maior na página do
 * produto (BuyBox). Feed do Google, JSON-LD e catálogos usam este, para o
 * Google ver o mesmo preço da página (o PIX aparece como desconto).
 */
export function listedPriceCents(priceCents: number, fees?: Partial<PublicCardFees>): number {
  return interestFreeHint(priceCents, fees).totalCents;
}

/**
 * Taxa efetiva de juros ao mês de um parcelamento (CDC art. 52, II: o
 * cliente vê a taxa, não só o valor dos juros): a taxa i em que n parcelas
 * iguais de `installmentCents`, a primeira em 30 dias, valem hoje
 * `principalCents`. 0 quando não há juros. Em fração (0.0079 = 0,79% a.m.).
 */
export function effectiveMonthlyRate(principalCents: number, installmentCents: number, n: number): number {
  if (n <= 1 || principalCents <= 0 || installmentCents * n <= principalCents) return 0;
  const presentValue = (i: number) => (installmentCents * (1 - (1 + i) ** -n)) / i;
  let lo = 1e-9,
    hi = 1;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (presentValue(mid) > principalCents) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Taxa ao ano equivalente a uma taxa ao mês (juros compostos). */
export function annualRate(monthly: number): number {
  return (1 + monthly) ** 12 - 1;
}
