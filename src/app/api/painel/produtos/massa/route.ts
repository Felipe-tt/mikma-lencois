import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { bulkChangesSchema, bulkUpdateFor, MAX_BULK_PRODUCTS, type BulkUpdate } from '@/lib/catalog/bulkProducts';
import { productInternalPath, withStorePrice } from '@/lib/catalog/productInternal';
import { repriceCarts } from '@/lib/catalog/repriceSite';
import { revalidateProduct } from '@/lib/catalog/revalidateProduct';
import { siteRuleFrom } from '@/lib/catalog/sitePrice';
import { adminDb } from '@/lib/firebase/admin';
import { requireStaff, safeJson, limitPerMinute } from '@/lib/platform/security';

const VALID_ID = /^[A-Za-z0-9_-]{1,128}$/;

const bodySchema = z
  .object({
    ids: z
      .array(z.string().regex(VALID_ID))
      .min(1)
      .max(MAX_BULK_PRODUCTS)
      .refine(ids => new Set(ids).size === ids.length, 'Produto repetido'),
    changes: bulkChangesSchema,
  })
  .strict();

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
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: 'Alteração inválida' }, { status: 400 });
  const { ids, changes } = parsed.data;

  const [settings, ...snaps] = await adminDb.getAll(
    adminDb.collection('settings').doc('store'),
    ...ids.map(id => adminDb.collection('products').doc(id)),
    ...ids.map(id => adminDb.doc(productInternalPath(id))),
  );
  const rule = siteRuleFrom(settings.data());
  const internals = snaps.splice(ids.length);

  const plans: Array<{ ref: FirebaseFirestore.DocumentReference; id: string; update: BulkUpdate }> = [];
  const problems: string[] = [];
  for (const [i, snap] of snaps.entries()) {
    if (!snap.exists) {
      problems.push(`${snap.id}: produto não existe mais`);
      continue;
    }
    const data = snap.data()!;
    // Preço da loja física: interno primeiro, depois o campo antigo (lib/catalog/productInternal).
    const out = bulkUpdateFor(withStorePrice(data, internals[i].data()), changes, rule);
    if ('error' in out) {
      problems.push(`${String(data.name ?? snap.id)}: ${out.error}`);
      continue;
    }
    plans.push({ ref: snap.ref, id: snap.id, update: out.update });
  }
  if (problems.length) {
    return NextResponse.json(
      { error: `Nada foi alterado. ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? '…' : ''}` },
      { status: 422 },
    );
  }

  const batch = adminDb.batch();
  for (const p of plans) {
    const { storePrice, ...update } = p.update;
    batch.update(p.ref, {
      ...update,
      // O preço da loja vai para o interno e sai do produto, que é público.
      ...(storePrice !== undefined ? { storePrice: FieldValue.delete() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (storePrice !== undefined) {
      batch.set(
        adminDb.doc(productInternalPath(p.id)),
        { storePrice, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    }
  }
  await batch.commit();

  // Carrinhos guardam o preço de quando o item entrou (como no repriceSite).
  if (changes.price) {
    await repriceCarts(new Map(plans.map(p => [p.id, p.update.price as number]))).catch(err => {
      console.error('[produtos/massa] carrinhos:', err);
    });
  }
  for (const p of plans) revalidateProduct(p.id);
  console.info('[produtos/massa]', staff.uid, plans.length, Object.keys(changes).join(','));
  return NextResponse.json({ ok: true, updated: plans.length });
}
