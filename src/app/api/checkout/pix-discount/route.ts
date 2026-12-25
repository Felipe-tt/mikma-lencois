import { NextResponse, connection } from 'next/server';

import { publicCardFees } from '@/lib/payments/gatewayFees';
import { cardMinCents } from '@/lib/payments/orderPricing';
import { getSettings } from '@/lib/settings/settings';

export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  try {
    const s = await getSettings();
    // Mínimo e taxa do cartão vão juntos: o checkout faz a mesma conta do servidor.
    return NextResponse.json(
      {
        pixDiscountThresholdCents: s.pixDiscountThresholdCents,
        pixDiscountPct: s.pixDiscountPct,
        cardMinCents: cardMinCents(s.creditMinOrderCents),
        cardFees: publicCardFees(s),
      },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' } },
    );
  } catch {
    // fallback para os valores padrão caso algo falhe
    return NextResponse.json(
      {
        pixDiscountThresholdCents: 180000,
        pixDiscountPct: 10,
        cardMinCents: cardMinCents(),
        cardFees: publicCardFees(undefined),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
