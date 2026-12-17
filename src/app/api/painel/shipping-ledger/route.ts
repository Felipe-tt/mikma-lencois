import { NextRequest, NextResponse } from 'next/server';
import { requireStaff } from '@/lib/security';
import { readShippingLedger, recomputeShippingLedger } from '@/lib/shipping-ledger';

// Abrir o painel lê o saldo gravado (uma leitura). Refazer lendo todos os
// pedidos fica para o POST (apagar pedido, botão Recalcular) e para a rotina
// diária, que pega também pedido apagado direto no banco.
export async function GET(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;

  return NextResponse.json(await readShippingLedger());
}

export async function POST(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;

  return NextResponse.json(await recomputeShippingLedger());
}
