/**
 * Tipos do frete sem dependência de servidor: o carrinho e o checkout
 * importam daqui, não de shippingPricing.ts (que usa o Firebase Admin).
 */
export interface ShippingOption {
  carrier: string;
  label: string;
  priceCents: number;
  estimatedDays: number;
  /** Só o transporte (Correios/Jadlog), sem os dias para postar. */
  transitDays?: number;
  /** Retirada e entrega local: quando fica pronto ou chega, no horário da loja. */
  whenLabel?: string;
  available: boolean;
  tag?: 'local' | 'economico' | 'rapido';
  error?: string;
  /** Uber Direct: quoteId retornado pela API para garantir o preço cotado no despacho */
  quoteId?: string;
  /**
   * Custo real do envio, SEMPRE preenchido no retorno de computeShippingOptions()
   *, mesmo quando priceCents é zerado por frete grátis. É o valor que a loja
   * de fato paga (ou vai pagar) pra transportadora. Opcional aqui porque é
   * preenchido de forma centralizada, não em cada função de cotação individual.
   * Nunca deve ser exposto ao cliente; usado internamente para registrar o
   * "caixa de frete" e travar despachos sem saldo. Ver src/lib/shipping/shippingLedger.ts.
   */
  realPriceCents?: number;
}

export interface PackageDimensions {
  weightKg: number;
  heightCm: number;
  widthCm: number;
  lengthCm: number;
}
