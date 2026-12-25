import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { notifyRestockRequests } from '@/lib/inventory/restockRequests';
import { cronUnauthorized } from '@/lib/platform/cronAuth';
import { confirmarTrocasPendentes } from '@/lib/returns/avisarCliente';

// Avisa quem pediu "avise-me quando chegar" das variações que voltaram ao
// estoque, e manda a confirmação de troca que falhou. De hora em hora.
export async function GET(req: NextRequest) {
  const unauthorized = cronUnauthorized(req);
  if (unauthorized) return unauthorized;

  // Uma falha nos avisos de reposição (leitura do estoque, por exemplo) não
  // pode pular a confirmação de troca, que a lei pede: cada parte roda à parte.
  const result = await notifyRestockRequests().catch(err => {
    console.error('[cron] avisos de reposição', err);
    return null;
  });
  // Aproveita a rodada: confirmação de troca que não saiu na hora.
  const trocas = await confirmarTrocasPendentes().catch(err => {
    console.error('[cron] confirmação de trocas', err);
    return { enviados: 0, erros: 1 };
  });
  if (!result) return NextResponse.json({ ok: false, trocas }, { status: 500 });
  return NextResponse.json({ ok: true, ...result, trocas });
}
