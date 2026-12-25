import { NextResponse, connection } from 'next/server';

import { googleUrl } from '@/lib/content/googleProfile';
import { storeLink } from '@/lib/content/storeLinks';
import { maxReservedUnits } from '@/lib/orders/reservedUnits';
import type { PublicSettings } from '@/lib/settings/publicSettings';
import { getSettings, getPauseNoticeNow, withPublicOffer } from '@/lib/settings/settings';
import { getShippingLedgerBalanceCents } from '@/lib/shipping/shippingLedger';

// Expõe apenas campos públicos (sem dados sensíveis de logística/admin)
export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  try {
    const [raw, pausedNotice, ledgerBalanceCents] = await Promise.all([getSettings(), getPauseNoticeNow(), getShippingLedgerBalanceCents()]);
    // Frete grátis suspenso pelo teto do caixa: o carrinho deixa de prometer.
    const s = withPublicOffer(raw, ledgerBalanceCents);
    return NextResponse.json({
      freeShippingThresholdCents: s.freeShippingThresholdCents ?? 0,
      creditMinOrderCents: s.creditMinOrderCents ?? 0,
      maxReservedUnits: maxReservedUnits(s.maxReservedUnitsPerCustomer),
      storeName: s.storeName,
      storeCity: s.storeCity,
      // Endereço da loja é público (retirada na loja, rodapé).
      storeAddress: s.storeAddress ?? '',
      storeNumber: s.storeNumber ?? '',
      storeNeighborhood: s.storeNeighborhood ?? '',
      storeState: s.storeState ?? '',
      storeCep: s.storeCep ?? '',
      storePhone: s.storePhone,
      storeEmail: s.storeEmail,
      storeCnpj: s.storeCnpj ?? '',
      instagramUrl: storeLink('instagramUrl', s.instagramUrl),
      whatsappUrl: storeLink('whatsappUrl', s.whatsappUrl),
      googleReviewUrl: googleUrl(s.googleReviewUrl),
      businessHours: s.businessHours,
      businessHoursTimezone: s.businessHoursTimezone,
      holidayHours: s.holidayHours ?? '',
      // Vendas pausadas: o carrinho e o checkout mostram o aviso e não deixam pagar.
      salesPausedNotice: pausedNotice,
    } satisfies PublicSettings, {
      headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
    });
  } catch {
    return NextResponse.json({}, { status: 500 });
  }
}
