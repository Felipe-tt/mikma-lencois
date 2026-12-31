import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { countRestockRequests } from '@/lib/inventory/restockRequests';
import { limitPerMinute, requireStaff } from '@/lib/platform/security';

/**
 * GET /api/painel/esperando: quantos clientes pediram "Avise-me" de cada SKU.
 * Só o número: o e-mail de quem pediu serve para o aviso e não sai daqui.
 */
export async function GET(req: NextRequest) {
  const decoded = await requireStaff(req);
  if (decoded instanceof NextResponse) return decoded;
  const limited = await limitPerMinute(req, 'painel-esperando', decoded.uid, 30, 'Aguarde um minuto.');
  if (limited) return limited;

  return NextResponse.json({ waiting: await countRestockRequests() });
}
