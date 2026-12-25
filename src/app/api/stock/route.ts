import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { adminDb } from '@/lib/firebase/admin';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests } from '@/lib/platform/security';

const SKU = /^[A-Za-z0-9_-]{1,120}$/;

/**
 * GET /api/stock?skus=a,b,c → { a: 3, b: 0 }
 *
 * Disponível (quantidade - reservado) por SKU, para o carrinho. O documento
 * de estoque tem o histórico de movimentações (vendas da loja física, nomes
 * da equipe), então deixou de ser público: aqui sai só o número.
 */
export async function GET(req: NextRequest) {
  if (!(await rateLimit(`stock:${getClientIp(req)}`, 60, 60_000))) {
    return tooManyRequests(rateLimitRetryAfter(`stock:${getClientIp(req)}`), 'Muitas consultas. Aguarde um pouco.');
  }
  const skus = [
    ...new Set(
      (req.nextUrl.searchParams.get('skus') ?? '')
        .split(',')
        .map(s => s.trim())
        .filter(s => SKU.test(s)),
    ),
  ].slice(0, 30);
  if (!skus.length) return NextResponse.json({});

  // Só os dois números: o documento também tem o histórico de movimentações.
  const snaps = await adminDb.getAll(...skus.map(sku => adminDb.collection('inventory').doc(sku)), {
    fieldMask: ['quantity', 'reserved'],
  });
  const out: Record<string, number> = {};
  snaps.forEach((snap, i) => {
    const inv = snap.data();
    // Sem documento de estoque: mesmo comportamento de antes (não limita).
    // Sem documento de estoque o pagamento recusa ("não está mais
    // disponível"): o carrinho mostrava 99 e o cliente só descobria no fim.
    out[skus[i]] = inv ? Math.max(0, (inv.quantity ?? 0) - (inv.reserved ?? 0)) : 0;
  });
  return NextResponse.json(out, { headers: { 'Cache-Control': 'private, max-age=10' } });
}
