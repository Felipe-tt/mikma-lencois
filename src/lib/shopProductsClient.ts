/**
 * Produtos do carrinho lidos na hora no Firestore (carrinho e checkout): o
 * preço daqui é o que o servidor cobra. As regras só deixam o cliente ler
 * produto à venda (active == true); o inativo ou excluído é recusado e vira
 * "indisponível". Um get por produto: consulta por id com `in` é recusada
 * inteira se um deles estiver fora do catálogo.
 */
import { doc, getDoc, type DocumentData } from 'firebase/firestore';

import { isPermissionDenied } from '@/lib/cartPrices';
import { db } from '@/lib/firebase/db';

export interface ShopProductRead {
  id: string;
  active: boolean;
  price: unknown;
  data: DocumentData | null;
}

export function readShopProducts(ids: string[]): Promise<ShopProductRead[]> {
  return Promise.all(
    ids.map(id =>
      getDoc(doc(db, 'products', id)).then(
        snap => ({
          id,
          active: snap.exists() ? snap.data().active !== false : false,
          price: snap.exists() ? (snap.data().price as unknown) : undefined,
          data: snap.exists() ? snap.data() : null,
        }),
        err => {
          // Antes a recusa derrubava a checagem inteira e o item seguia adiante.
          if (!isPermissionDenied(err)) throw err;
          return { id, active: false, price: undefined, data: null };
        },
      ),
    ),
  );
}
