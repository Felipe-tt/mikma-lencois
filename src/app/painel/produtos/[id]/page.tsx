'use client';

import { doc, getDocFromServer } from 'firebase/firestore';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';

import ProductForm from '@/components/seller/ProductForm';
import { withStorePrice } from '@/lib/catalog/productInternal';
import { loadInternalStorePrice } from '@/lib/catalog/productInternal.client';
import { db } from '@/lib/firebase/db';
import type { Product } from '@/types';

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // O preço da loja física fica no documento interno (lib/catalog/productInternal).
    // Sem internet a leitura falhava calada e a tela ficava carregando para sempre.
    let on = true;
    // Do servidor: a cópia velha do aparelho, salva, desfazia preço e fotos.
    Promise.all([getDocFromServer(doc(db, 'products', id)), loadInternalStorePrice(id)])
      .then(([snap, internal]) => {
        if (on && snap.exists()) {
          setProduct(withStorePrice({ id: snap.id, ...snap.data() } as Product, internal));
        }
      })
      .catch(err => {
        console.error('[painel/produtos/editar]', err);
        if (on) setFailed(true);
      })
      .finally(() => {
        if (on) setLoading(false);
      });
    // O Next guarda esta tela escondida ao sair. Reaberta, o formulário velho
    // continuava nos campos (até o que foi descartado em "Sair sem salvar"), e
    // salvar desfazia o preço e a visibilidade mudados depois na lista.
    return () => {
      on = false;
      setProduct(null);
      setFailed(false);
      setLoading(true);
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="skeleton border border-mist h-14 rounded-xl" />
        ))}
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex flex-col items-center gap-4 py-10 text-center">
        <p className="text-[15px] text-ink sm:text-sm">
          {failed
            ? 'Não deu para abrir este produto. Confira a internet e tente de novo.'
            : 'Este produto não existe mais. Pode ter sido apagado.'}
        </p>
        {failed ? (
          <button type="button" onClick={() => window.location.reload()} className="btn-primary px-6 py-3 text-[15px]">
            Tentar de novo
          </button>
        ) : null}
        <Link
          href="/painel/produtos"
          className="border border-mist inline-flex min-h-12 items-center rounded-xl px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
        >
          Voltar para Produtos
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-normal text-ink">Editar produto</h1>
          <p className="mt-1 text-[15px] text-mid sm:text-[13px]">{product.name}</p>
        </div>
        {/* Conferir como o cliente vê, sem sair do que está editando. */}
        {product.active && (
          <a
            href={`/produtos/${product.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="border border-mist inline-flex min-h-12 shrink-0 items-center rounded-xl px-4 text-[15px] font-semibold text-ink transition-colors hover:bg-warm sm:text-[13px]"
          >
            Ver na loja
          </a>
        )}
      </div>
      <ProductForm initial={product} />
    </div>
  );
}
