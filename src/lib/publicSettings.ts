/** O que /api/settings/public devolve (só campos públicos da loja). */
export interface PublicSettings {
  freeShippingThresholdCents: number;
  creditMinOrderCents: number;
  /** Teto de peças em pedidos não pagos por cliente (aviso no carrinho e no checkout). */
  maxReservedUnits: number;
  storeName: string;
  storeCity: string;
  storeAddress: string;
  storeNumber: string;
  storeNeighborhood: string;
  storeState: string;
  storeCep: string;
  storePhone: string;
  storeEmail: string;
  storeCnpj: string;
  instagramUrl: string;
  whatsappUrl: string;
  googleReviewUrl: string;
  businessHours: string;
  businessHoursTimezone: string;
  holidayHours: string;
  salesPausedNotice: string | null;
}

/**
 * Busca as configurações públicas. Com erro (rede ou 500) devolve {}: quem
 * chama trata cada campo como opcional e a tela segue com os padrões.
 */
export async function fetchPublicSettings(): Promise<Partial<PublicSettings>> {
  try {
    const res = await fetch('/api/settings/public');
    return res.ok ? ((await res.json()) as Partial<PublicSettings>) : {};
  } catch {
    return {};
  }
}
