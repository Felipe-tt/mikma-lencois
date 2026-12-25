/**
 * Leitura do preço da loja física no painel (ver lib/catalog/productInternal.ts).
 * Um get por produto: o documento interno fica embaixo de cada produto.
 */
import { doc, getDoc } from 'firebase/firestore';

import { productInternalPath } from '@/lib/catalog/productInternal';
import { db } from '@/lib/firebase/db';

/** storePrice do interno de cada id que tem; falha de um não derruba os outros. */
export async function loadInternalStorePrices(ids: string[]): Promise<Map<string, { storePrice?: unknown }>> {
  const out = new Map<string, { storePrice?: unknown }>();
  await Promise.all(
    [...new Set(ids)].map(id =>
      getDoc(doc(db, productInternalPath(id)))
        .then(s => {
          if (s.exists()) out.set(id, s.data());
        })
        .catch(() => {
          /* sem o interno: fica o preço antigo do produto */
        }),
    ),
  );
  return out;
}
