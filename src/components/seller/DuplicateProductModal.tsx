'use client';

/**
 * Popup "Duplicar produto existente" — ponto de partida rápido pro
 * cadastro de um produto parecido com um que já existe (mesma categoria,
 * tamanho, tecidos, especificações). Copia só o que tende a se repetir
 * entre produtos parecidos; NUNCA copia fotos, cores ou quantidade em
 * estoque, que são específicas daquele lote/produto.
 */

import { collection, getDocsFromServer, orderBy, query, limit as fbLimit } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { Overlay } from '@/components/ui/Overlay';
import { Thumb } from '@/components/ui/Thumb';
import { withStorePrice } from '@/lib/catalog/productInternal';
import { loadInternalStorePrice } from '@/lib/catalog/productInternal.client';
import { SIZE_LABEL } from '@/lib/catalog/productOptions';
import { db } from '@/lib/firebase/db';
import { foldText } from '@/lib/shared/text';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

interface Props {
  onPick: (product: Product) => void;
  onClose: () => void;
}

export function DuplicateProductModal({ onPick, onClose }: Props) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    getDocsFromServer(query(collection(db, 'products'), orderBy('createdAt', 'desc'), fbLimit(80)))
      .then(snap => setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Product)))
      .catch(() => setLoadError('Não foi possível carregar os produtos. Feche e tente de novo.'))
      .finally(() => setLoading(false));
  }, []);

  const filtered = search.trim() ? products.filter(p => foldText(p.name).includes(foldText(search.trim()))) : products;

  return (
    <Overlay
      onClose={onClose}
      labelledBy="duplicate-title"
      className="bg-paper flex max-h-[80dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl shadow-xl"
    >
      {close => (
        <>
          <div className="border-mist shrink-0 border-b p-4">
            <h2 id="duplicate-title" className="mb-2 text-[17px] font-bold text-ink sm:text-[14px]">
              Duplicar produto existente
            </h2>
            <p className="mb-3 text-[15px] text-faint sm:text-[11px]">
              Copia nome, categoria, tamanho, tecidos, peso e especificações. Fotos, cores e estoque ficam em branco pra
              você preencher.
            </p>
            <input
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar produto..."
              className="input"
            />
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading && (
              <div className="p-3">
                <div className="flex flex-col gap-2" aria-busy="true">
                  <span className="sr-only">Carregando</span>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="skeleton h-14 !rounded-lg" />
                  ))}
                </div>
              </div>
            )}
            {loadError && (
              <p role="alert" className="py-8 text-center text-[15px] text-red-600 sm:text-[12px]">
                {loadError}
              </p>
            )}
            {!loading && !loadError && filtered.length === 0 && (
              <p className="py-8 text-center text-[15px] text-faint sm:text-[12px]">Nenhum produto encontrado</p>
            )}
            {!loading &&
              filtered.map(p => (
                <button
                  key={p.id}
                  type="button"
                  // Com o preço da loja física, que fica no interno (lib/catalog/productInternal).
                  onClick={() => {
                    setLoadError('');
                    loadInternalStorePrice(p.id).then(
                      internal => onPick(withStorePrice(p, internal)),
                      () => setLoadError('Não deu para copiar este produto. Confira a internet e tente de novo.'),
                    );
                  }}
                  className="flex w-full items-center gap-3 border-b border-mist/50 px-4 py-2.5 text-left transition-colors last:border-0 hover:bg-warm"
                >
                  {p.images?.[0] ? (
                    <span className="border border-mist relative h-10 w-10 shrink-0 overflow-hidden rounded-xl">
                      <Thumb src={p.images[0]} sizes="40px" />
                    </span>
                  ) : (
                    <div className="h-10 w-10 shrink-0 rounded-xl bg-mist/40" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium text-ink sm:text-[13px]">{p.name}</p>
                    <p className="truncate text-sm text-faint sm:text-[11px]">
                      {p.category}
                      {p.variants?.[0]?.size && ` · ${SIZE_LABEL[p.variants[0].size] ?? p.variants[0].size}`}
                      {' · '}
                      {formatCurrency(p.price)}
                    </p>
                  </div>
                </button>
              ))}
          </div>

          <div className="border-mist shrink-0 border-t p-3">
            <button
              type="button"
              onClick={close}
              className="border border-mist w-full rounded-xl px-4 py-2.5 text-[15px] font-medium text-mid transition-[background-color,color,transform] duration-150 hover:bg-warm hover:text-ink active:scale-[0.98] sm:text-[13px]"
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </Overlay>
  );
}
