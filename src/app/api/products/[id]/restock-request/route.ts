import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

import { getProductSnap, saveRestockRequest } from '@/lib/catalog/repository.server';
import { restockEmailSchema, restockRequestBodySchema, restockVariantSchema } from '@/lib/catalog/schema';
import { restockRequestId } from '@/lib/inventory/restockRequests';
import { rateLimit, rateLimitRetryAfter } from '@/lib/platform/rateLimit';
import { getClientIp, tooManyRequests, validateBody } from '@/lib/platform/security';

// "Avise-me quando chegar" numa variação esgotada. Público (não exige
// conta). Limite por IP e por e-mail: sem o segundo, dava para inscrever o
// e-mail de outra pessoa em vários produtos.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ip = getClientIp(req);
  const ipKey = `restock:ip:${ip}`;
  if (!(await rateLimit(ipKey, 10, 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(ipKey));

  const { id } = await params;
  if (!/^[\w-]{1,64}$/.test(id)) return NextResponse.json({ error: 'Produto inválido' }, { status: 400 });

  const body = await validateBody(req, restockRequestBodySchema);
  if (!body.ok) return NextResponse.json({ error: 'Não deu para registrar agora. Tente de novo.' }, { status: 400 });
  const parsedEmail = restockEmailSchema.safeParse(body.data.email);
  if (!parsedEmail.success) return NextResponse.json({ error: 'Confira o e-mail.' }, { status: 400 });
  const parsedVariant = restockVariantSchema.safeParse(body.data.variantId);
  if (!parsedVariant.success) return NextResponse.json({ error: 'Escolha o tamanho de novo.' }, { status: 400 });
  const email = parsedEmail.data;
  const variantId = parsedVariant.data;

  const emailKey = `restock:email:${email}`;
  if (!(await rateLimit(emailKey, 5, 24 * 60 * 60 * 1000))) return tooManyRequests(rateLimitRetryAfter(emailKey));

  const product = await getProductSnap(id);
  const p = product.data();
  if (!p || p.active !== true || !(p.variants as Array<{ id: string }> | undefined)?.some(v => v.id === variantId)) {
    return NextResponse.json({ error: 'Produto indisponível' }, { status: 404 });
  }

  // createdAt novo a cada pedido: pedir de novo depois de se descadastrar
  // vale como consentimento para este aviso (o cron compara as datas).
  await saveRestockRequest(restockRequestId(id, variantId, email), {
    productId: id,
    variantId,
    email,
    createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ ok: true });
}
