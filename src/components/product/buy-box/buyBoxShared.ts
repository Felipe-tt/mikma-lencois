import type { PublicCardFees } from '@/lib/payments/gatewayFees';
import type { PackageLine } from '@/lib/shipping/packageContents';
import type { Product, InventoryItem } from '@/types';

export interface Props {
  product: Product;
  inventory: InventoryItem[];
  pixDiscountThresholdCents: number;
  pixDiscountPct: number;
  cardFees?: PublicCardFees; // taxa do cartão (Configurações), para a parcela bater com o checkout
  note?: string; // ex: "Fronha trocada: Floral Rosa", escolhida no JogoDeCamaFronhaPicker acima
  swapSku?: string; // SKU da fronha trocada, pra reservar estoque dela junto (ver JogoDeCamaBuyBox)
  maxQty?: number; // limite extra (ex: estoque da fronha trocada cobre só N jogos)
  swapImage?: string; // miniatura da fronha trocada, para o carrinho mostrar
  swapQtyPerUnit?: number; // quantas fronhas por unidade deste item (não multiplicado aqui — expandStockLines faz isso na hora de reservar/liberar)
  packageLines?: PackageLine[]; // o que vem no pacote de cada tamanho (cartão da embalagem), ver src/lib/shipping/packageContents.ts
  packageNote?: string; // observação das medidas (ex.: ±2 cm após lavagem)
}

export interface ShipOption {
  carrier: string;
  label: string;
  priceCents: number;
  estimatedDays: number;
  tag?: 'local' | 'economico' | 'rapido';
  /** Retirada e entrega local: quando fica pronto ou chega (horário da loja). */
  whenLabel?: string;
}

// Mesmos selos do checkout.
export const SHIP_TAG: Record<string, string> = { economico: 'Econômico', rapido: 'Mais rápido' };

export const noSubscribe = () => () => {};
