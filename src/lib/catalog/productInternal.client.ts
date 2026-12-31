/**
 * Leitura do preço da loja física no painel (ver lib/catalog/productInternal.ts).
 * Um get por produto: o documento interno fica embaixo de cada produto.
 */
import { doc, getDoc, getDocFromServer } from 'firebase/firestore';

import { productInternalPath } from '@/lib/catalog/productInternal';
import { db } from '@/lib/firebase/db';

/**
 * storePrice do interno para abrir o cadastro (editar e duplicar). A falha
 * sobe: com sinal ruim o formulário abria com o preço do site no lugar do da
 * loja, e salvar somava o acréscimo do site de novo.
 */
export async function loadInternalStorePrice(id: string): Promise<{ storePrice?: unknown } | undefined> {
  const s = await getDocFromServer(doc(db, productInternalPath(id)));
  return s.exists() ? s.data() : undefined;
}

/** Os mesmos, para a prévia do preço em massa: um que falha sobe, senão ela partia do preço errado. */
export async function loadInternalStorePricesOrFail(ids: string[]): Promise<Map<string, { storePrice?: unknown }>> {
  const all = await Promise.all(ids.map(async id => [id, await loadInternalStorePrice(id)] as const));
  return new Map(all.flatMap(([id, data]) => (data ? [[id, data] as const] : [])));
}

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
