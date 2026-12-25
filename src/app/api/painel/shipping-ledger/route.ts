import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { requireStaff, limitPerMinute } from '@/lib/platform/security';
import { readShippingLedger, recomputeShippingLedger } from '@/lib/shipping/shippingLedger';

// Abrir o painel lê o saldo gravado (uma leitura). Refazer a partir dos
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
  // Refazer lê todos os pedidos: sem teto, cliques repetidos (ou uma conta
  // da equipe invadida) viravam milhares de leituras no banco.
  const limited = await limitPerMinute(
    req,
    'shipping-ledger-recompute',
    decoded.uid,
    6,
    'Recalculando há pouco. Aguarde um minuto.',
  );
  if (limited) return limited;

  return NextResponse.json(await recomputeShippingLedger());
}
