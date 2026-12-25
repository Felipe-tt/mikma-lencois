import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { repriceSite } from '@/lib/catalog/repriceSite';
import { verifyAuth, limitPerMinute } from '@/lib/platform/security';

/**
 * POST /api/painel/precos-site
 *
 * Refaz o preço do site de todos os produtos (acréscimo, arredondamento e
 * taxa do PIX salvos nas configurações). Ver lib/catalog/repriceSite.
 */
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;
  const limited = await limitPerMinute(
    req,
    'precos-site',
    auth.decoded.uid,
    5,
    'Muitas tentativas. Aguarde um minuto.',
  );
  if (limited) return limited;
  const out = await repriceSite();
  return NextResponse.json({ ok: true, ...out });
}
