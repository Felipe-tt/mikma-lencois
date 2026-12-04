import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/security';
import { recomputeShippingLedger } from '@/lib/shipping-ledger';

// Refaz o saldo a partir dos pedidos a cada leitura: pedido apagado (pelo
// painel ou direto no banco) deixa de contar sem depender de quem apagou.
export async function GET(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;

  const ledger = await recomputeShippingLedger();
  return NextResponse.json(ledger);
}
