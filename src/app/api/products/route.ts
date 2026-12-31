import type { NextRequest } from 'next/server';
import { NextResponse, connection } from 'next/server';

import { getCatalog } from '@/lib/catalog/catalog';
import { emptyCatalogResponse } from '@/lib/catalog/emptyCatalog';
import { productCreateSchema } from '@/lib/catalog/productSchema';
import { createProductWithInventory } from '@/lib/catalog/repository.server';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { requireStaff, safeJson, tooManyRequests } from '@/lib/platform/security';

// Pública: lê o catálogo do cache do servidor (antes cada chamada lia todos
// os produtos no Firestore) e a CDN guarda a resposta (ver proxy.ts).
export async function GET() {
  await connection(); // na hora, não no build (o build não lê o banco)
  const products = await getCatalog();
  if (products.length === 0) return emptyCatalogResponse();
  return NextResponse.json(
    { products },
    {
      headers: {
        // CDN e browser cacheiam 5min; pode revalidar em bg por até 1h
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
      },
    },
  );
}

export async function POST(req: NextRequest) {
  const seller = await requireStaff(req);
  if (seller instanceof NextResponse) return seller;

  // Rate limit: 30 produtos/hora por vendedor
  const key = `products:create:${seller.uid}`;
  if (!(await rateLimit(key, 30, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const body = await safeJson(req, 32768); // 32KB max
  if (!body.ok) return body.response;

  const parse = productCreateSchema.safeParse(body.data);
  if (!parse.success) return NextResponse.json({ error: parse.error.flatten() }, { status: 400 });

  const id = await createProductWithInventory(parse.data, seller.uid);

  return NextResponse.json({ id }, { status: 201 });
}
