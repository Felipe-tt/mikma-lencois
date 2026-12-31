import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { bulkUpdateFor, currentStorePrice, type BulkUpdate } from '@/lib/catalog/bulkProducts';
import { withStorePrice } from '@/lib/catalog/productInternal';
import { applyBulkProductUpdates, getProductsForBulk } from '@/lib/catalog/repository.server';
import { repriceCarts } from '@/lib/catalog/repriceSite';
import { revalidateProduct } from '@/lib/catalog/revalidateProduct';
import { bulkProductsSchema } from '@/lib/catalog/schema';
import { siteRuleFrom } from '@/lib/catalog/sitePrice';
import { logInfo } from '@/lib/platform/log';
import { requireStaff, safeJson, limitPerMinute } from '@/lib/platform/security';

const PRICES_MOVED =
  'Os preços já mudaram desde que você abriu esta janela: a sua alteração pode já ter entrado. Feche e confira a lista antes de repetir.';

/**
 * POST /api/painel/produtos/massa: muda preço, visibilidade ou peso de
 * vários produtos de uma vez (lista de produtos do painel). O preço do
 * site sai do preço da loja pela regra das Configurações, como no cadastro.
 * Tudo ou nada: se o preço de algum produto ficaria inválido, nada é gravado.
 */
export async function POST(req: NextRequest) {
  const staff = await requireStaff(req);
  if (staff instanceof NextResponse) return staff;
  const limited = await limitPerMinute(
    req,
    'produtos-massa',
    staff.uid,
    10,
    'Muitas alterações seguidas. Aguarde um minuto.',
  );
  if (limited) return limited;

  const body = await safeJson(req, 16384);
  if (!body.ok) return body.response;
  const parsed = bulkProductsSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: 'Alteração inválida' }, { status: 400 });
  const { ids, changes, from } = parsed.data;

  const [settings, ...snaps] = await getProductsForBulk(ids);
  const rule = siteRuleFrom(settings.data());
  const internals = snaps.splice(ids.length);

  const plans: Array<{ id: string; update: BulkUpdate }> = [];
  const problems: string[] = [];
  for (const [i, snap] of snaps.entries()) {
    if (!snap.exists) {
      problems.push(`${snap.id}: produto não existe mais`);
      continue;
    }
    const data = snap.data()!;
    // Preço da loja física: interno primeiro, depois o campo antigo (lib/catalog/productInternal).
    const current = withStorePrice(data, internals[i].data());
    if (changes.price && from && currentStorePrice(current) !== from[i]) {
      return NextResponse.json({ error: PRICES_MOVED }, { status: 409 });
    }
    const out = bulkUpdateFor(current, changes, rule);
    if ('error' in out) {
      problems.push(`${String(data.name ?? snap.id)}: ${out.error}`);
      continue;
    }
    plans.push({ id: snap.id, update: out.update });
  }
  if (problems.length) {
    return NextResponse.json(
      { error: `Nada foi alterado. ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}` },
      { status: 422 },
    );
  }

  await applyBulkProductUpdates(plans);

  // Carrinhos guardam o preço de quando o item entrou (como no repriceSite).
  if (changes.price) {
    await repriceCarts(new Map(plans.map(p => [p.id, p.update.price as number]))).catch(err => {
      console.error('[produtos/massa] carrinhos:', err);
    });
  }
  for (const p of plans) revalidateProduct(p.id);
  logInfo('[produtos/massa]', staff.uid, plans.length, Object.keys(changes).join(','));
  return NextResponse.json({ ok: true, updated: plans.length });
}
