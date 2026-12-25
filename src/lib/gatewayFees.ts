/**
 * Taxas da AbacatePay (tabela pública: PIX R$ 0,80 por cobrança; cartão
 * percentual por número de parcelas + R$ 0,60, sobre o total da venda).
 * A tabela do cartão é a do prazo de recebimento em 30 dias (sem
 * antecipação): 3,50% à vista até 15,45% em 12x. Cada parcela a mais custa
 * cerca de 1 ponto, com um salto de 1,5 no 2x e no 7x (abacatepay.com/pricing).
 *
 * PIX: a taxa entra no preço do site (cada produto), junto do acréscimo.
 * Cartão: a taxa entra no total do pedido no cartão, pela parcela escolhida,
 * de modo que a loja recebe o mesmo que receberia sem a taxa.
 *
 * A taxa do PIX é conferida em toda cobrança real (a AbacatePay devolve o
 * valor cobrado em platformFee). Mudou, o painel atualiza sozinho e avisa.
 */

/** Parcelas que têm taxa própria (1x a 12x). */
export const CARD_FEE_INSTALLMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
type CardPctKey = `abacateFeeCardPct${(typeof CARD_FEE_INSTALLMENTS)[number]}x`;
export const cardPctKey = (n: number) => `abacateFeeCardPct${n}x` as CardPctKey;

export type GatewayFeeSettings = {
  abacateFeePixCents: number;
  abacateFeePixInPrice: boolean;
  abacateFeeCardFixedCents: number;
  abacateFeeCardToCustomer: boolean;
} & Record<CardPctKey, number>;

/** Prazo de 30 dias (sem antecipação), em %. */
const CARD_PCT_30_DIAS = [3.5, 5, 5.99, 6.99, 7.98, 8.98, 10.47, 11.47, 12.46, 13.46, 14.45, 15.45];

export const GATEWAY_FEE_DEFAULTS: GatewayFeeSettings = {
  abacateFeePixCents: 80,
  abacateFeePixInPrice: true,
  abacateFeeCardFixedCents: 60,
  abacateFeeCardToCustomer: true,
  ...(Object.fromEntries(CARD_FEE_INSTALLMENTS.map(n => [cardPctKey(n), CARD_PCT_30_DIAS[n - 1]])) as Record<
    CardPctKey,
    number
  >),
};

const num = (v: unknown, fallback: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(max, n) : fallback;
};

/** Valores do banco já conferidos (faltando, vale a tabela pública). */
export function normalizeFees(s: Partial<Record<keyof GatewayFeeSettings, unknown>> | undefined): GatewayFeeSettings {
  const d = GATEWAY_FEE_DEFAULTS;
  return {
    abacateFeePixCents: Math.round(num(s?.abacateFeePixCents, d.abacateFeePixCents, 1000)),
    abacateFeePixInPrice:
      s?.abacateFeePixInPrice === undefined ? d.abacateFeePixInPrice : s.abacateFeePixInPrice === true,
    abacateFeeCardFixedCents: Math.round(num(s?.abacateFeeCardFixedCents, d.abacateFeeCardFixedCents, 1000)),
    abacateFeeCardToCustomer:
      s?.abacateFeeCardToCustomer === undefined ? d.abacateFeeCardToCustomer : s.abacateFeeCardToCustomer === true,
    ...(Object.fromEntries(
      CARD_FEE_INSTALLMENTS.map(n => [cardPctKey(n), num(s?.[cardPctKey(n)], d[cardPctKey(n)], 30)]),
    ) as Record<CardPctKey, number>),
  };
}

/** Quanto do PIX vai no preço de cada produto (0 se a loja não repassa). */
export function pixFeeInPriceCents(s: Partial<Record<keyof GatewayFeeSettings, unknown>> | undefined): number {
  const f = normalizeFees(s);
  return f.abacateFeePixInPrice ? f.abacateFeePixCents : 0;
}

/** Percentual do cartão (em %) para o número de parcelas. */
export function cardFeePct(f: GatewayFeeSettings, installments: number): number {
  const n = Math.min(12, Math.max(1, Math.round(installments) || 1));
  return f[cardPctKey(n)];
}

interface CardFee {
  fixedCents: number;
  /** Fração, ex: 0.035 para 3,5%. */
  rate: number;
}

const NO_CARD_FEE: CardFee = { fixedCents: 0, rate: 0 };

/** Taxa do cartão que o cliente paga nesse parcelamento (zero se a loja absorve). */
export function cardFeeFor(
  s: Partial<Record<keyof GatewayFeeSettings, unknown>> | undefined,
  installments: number,
): CardFee {
  const f = normalizeFees(s);
  if (!f.abacateFeeCardToCustomer) return NO_CARD_FEE;
  return { fixedCents: f.abacateFeeCardFixedCents, rate: cardFeePct(f, installments) / 100 };
}

/** Só os campos de taxa, para mandar ao navegador (checkout, carrinho, produto). */
export function publicCardFees(s: Partial<Record<keyof GatewayFeeSettings, unknown>> | undefined) {
  const f = normalizeFees(s);
  return {
    abacateFeeCardToCustomer: f.abacateFeeCardToCustomer,
    abacateFeeCardFixedCents: f.abacateFeeCardFixedCents,
    ...(Object.fromEntries(CARD_FEE_INSTALLMENTS.map(n => [cardPctKey(n), f[cardPctKey(n)]])) as Record<
      CardPctKey,
      number
    >),
  };
}
export type PublicCardFees = ReturnType<typeof publicCardFees>;
