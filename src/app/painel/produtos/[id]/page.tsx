'use client';

import { doc, getDoc } from 'firebase/firestore';
import { use, useEffect, useState } from 'react';

import ProductForm from '@/components/seller/ProductForm';
import { withStorePrice } from '@/lib/catalog/productInternal';
import { loadInternalStorePrices } from '@/lib/catalog/productInternal.client';
import { db } from '@/lib/firebase/db';
import type { Product } from '@/types';

export default function EditarProdutoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // O preço da loja física fica no documento interno (lib/catalog/productInternal).
    Promise.all([getDoc(doc(db, 'products', id)), loadInternalStorePrices([id])]).then(([snap, internal]) => {
      if (snap.exists()) setProduct(withStorePrice({ id: snap.id, ...snap.data() } as Product, internal.get(id)));
      setLoading(false);
    });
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
    return <div className="py-8 text-center text-[15px] text-red-700 sm:text-sm">Produto não encontrado.</div>;
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Editar produto</h1>
        <p className="mt-1 text-[15px] text-faint sm:text-xs">{product.name}</p>
      </div>
      <ProductForm initial={product} />
    </div>
  );
}
