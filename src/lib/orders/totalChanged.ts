import { NextResponse } from 'next/server';

import { formatCurrency } from '@/lib/utils/format';

/**
 * O total subiu entre a tela e a cobrança (o cupom caiu, o frete ou o preço
 * mudou): não cobra um valor que a pessoa não viu. Diz por quê e quanto é, e
 * o próximo toque já vai com o valor novo. Total menor segue direto. Página
 * aberta antes desta regra não manda o total e segue como era.
 */
export function totalWentUp(
  expectedCents: number | undefined,
  totalCents: number,
  coupon: { dropped?: string },
): NextResponse | null {
  if (expectedCents === undefined || totalCents <= expectedCents) return null;
  const why = coupon.dropped ?? 'O valor do pedido mudou';
  return NextResponse.json(
    {
      error: `${why}. O total agora é ${formatCurrency(totalCents)}: confira e toque de novo para pagar.`,
      code: 'AMOUNT_CHANGED',
      totalCents,
    },
    { status: 409 },
  );
}
