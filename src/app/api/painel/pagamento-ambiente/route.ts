import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { requireStaff } from '@/lib/platform/security';

// Diz ao painel quais chaves da AbacatePay o servidor tem (só se existem,
// nunca o valor), para o botão de Dev Mode não quebrar o checkout.
export async function GET(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;

  return NextResponse.json({
    producao: !!process.env.ABACATEPAY_API_KEY,
    teste: !!process.env.ABACATEPAY_SANDBOX_API_KEY,
  });
}
