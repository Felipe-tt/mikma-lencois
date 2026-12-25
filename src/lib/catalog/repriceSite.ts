import 'server-only';

import { FieldPath, FieldValue, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { revalidatePath, revalidateTag } from 'next/cache';

import { productInternalPath, savedStorePrice } from '@/lib/catalog/productInternal';
import { sitePriceCents, siteRuleFrom } from '@/lib/catalog/sitePrice';
import { adminDb } from '@/lib/firebase/admin';

/**
 * Refaz o preço do site de todos os produtos com a regra salva nas
 * configurações: price = storePrice (loja física) + acréscimo + taxa do PIX.
 * Produto antigo sem storePrice usa o preço atual como o da loja. Carrinhos
 * abertos passam a mostrar o preço novo (o checkout já cobra o do produto).
 */
export async function repriceSite(): Promise<{ products: number; carts: number }> {
  // Lê direto do banco: quem chama acabou de salvar a regra.
  const snap = await adminDb.collection('settings').doc('store').get();
  const rule = siteRuleFrom(snap.data());

  const products = await adminDb.collection('products').get();
  // Preço da loja física: no interno de cada produto (lib/catalog/productInternal).
  const internals = products.empty
    ? []
    : await adminDb.getAll(...products.docs.map(d => adminDb.doc(productInternalPath(d.id))));
  const newPrice = new Map<string, number>();
  let batch = adminDb.batch();
  let pending = 0;
  let changed = 0;
  for (const [i, d] of products.docs.entries()) {
    const data = d.data();
    const internal = internals[i]?.data();
    const saved = savedStorePrice(data, internal);
    const store = saved ?? (Number(data.price) || 0);
    if (store <= 0) continue;
    const price = sitePriceCents(store, rule);
    newPrice.set(d.id, price);
    if (price === data.price && saved === store) continue;
    // Ao gravar, o preço da loja vai para o interno e sai do produto.
    batch.update(d.ref, { storePrice: FieldValue.delete(), price, updatedAt: FieldValue.serverTimestamp() });
    batch.set(
      adminDb.doc(productInternalPath(d.id)),
      { storePrice: store, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    changed++;
    if (++pending === 200) {
      await batch.commit();
      batch = adminDb.batch();
      pending = 0;
    }
  }
  if (pending) await batch.commit();

  // Carrinhos guardam o preço de quando o item entrou.
  const carts = changed ? await repriceCarts(newPrice) : 0;

  revalidatePath('/', 'layout');
  revalidateTag('products', { expire: 0 });
  return { products: changed, carts };
}

const CART_PAGE = 500;

/**
 * Atualiza o preço guardado nos carrinhos, em páginas: todo visitante que
 * põe algo no carrinho tem um documento, e ler a coleção inteira de uma vez
 * (isto também roda dentro do webhook do PIX, por gatewayFeeWatch) estourava
 * memória e tempo. Cada carrinho só é gravado se não mudou desde a leitura
 * (lastUpdateTime): senão um item posto pelo cliente nesse meio tempo sumia.
 * Quem mudou fica com o preço antigo até a próxima mudança de preço; o
 * checkout cobra o preço do produto de qualquer jeito.
 */
export async function repriceCarts(newPrice: Map<string, number>): Promise<number> {
  let carts = 0;
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const base = adminDb.collection('carts').orderBy(FieldPath.documentId());
    const page = await (last ? base.startAfter(last) : base).limit(CART_PAGE).get();
    const writes: Array<Promise<number>> = [];
    for (const c of page.docs) {
      const items = (c.data().items ?? []) as Array<{ productId?: string; unitPrice?: number }>;
      let touched = false;
      const next = items.map(i => {
        const p = i.productId ? newPrice.get(i.productId) : undefined;
        if (p && p !== i.unitPrice) {
          touched = true;
          return { ...i, unitPrice: p };
        }
        return i;
      });
      if (!touched) continue;
      writes.push(
        c.ref.update({ items: next }, { lastUpdateTime: c.updateTime }).then(
          () => 1,
          () => 0,
        ),
      );
    }
    carts += (await Promise.all(writes)).reduce((a, b) => a + b, 0);
    if (page.size < CART_PAGE) return carts;
    last = page.docs[page.docs.length - 1];
  }
}
