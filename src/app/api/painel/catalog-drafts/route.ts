import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { createCatalogDrafts, listCatalogDrafts } from '@/lib/catalog/repository.server';
import { catalogDraftImportSchema } from '@/lib/catalog/schema';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { verifyAuth, tooManyRequests, safeJson } from '@/lib/platform/security';

// Lista todos os rascunhos (qualquer seller/admin pode ver e continuar
// trabalhando neles, não é "por dono", já que a loja é gerida em conjunto).
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const snap = await listCatalogDrafts();

  const drafts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return NextResponse.json({ drafts });
}

// Importação em lote a partir de um CSV já parseado no browser, cria um
// rascunho por linha, sem validar campos obrigatórios (a ideia é deixar
// incompleto e ir completando aos poucos, inclusive com imagens depois).
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { roles: ['seller', 'admin'] });
  if (!auth.ok) return auth.response;

  const key = `catalog-drafts:import:${auth.decoded.uid}`;
  if (!(await rateLimit(key, 10, 60 * 60 * 1000))) {
    return tooManyRequests(rateLimitRetryAfter(key));
  }

  const body = await safeJson(req, 262144); // 256KB, CSVs grandes de catálogo
  if (!body.ok) return body.response;

  const parsed = catalogDraftImportSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const ids = await createCatalogDrafts(parsed.data.items, auth.decoded.uid);

  return NextResponse.json({ created: ids.length, ids }, { status: 201 });
}
