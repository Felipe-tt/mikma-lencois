import { collection, query, where, limit as fbLimit, getDocs } from 'firebase/firestore';
import { useState, useEffect } from 'react';

import { savedStorePrice } from '@/lib/catalog/productInternal';
import { loadInternalStorePrices } from '@/lib/catalog/productInternal.client';
import { db } from '@/lib/firebase/db';

import type { ProductBasics } from './productBasics';

// Sugestão de preço pela média de produtos parecidos.
export function usePriceSuggestion({ isEdit, category, size }: ProductBasics) {
  // ── Sugestão de preço: tira a maior dúvida de quem não é do ramo ──
  // "quanto eu cobro?" — olha produtos parecidos (mesma categoria, de
  // preferência mesmo tamanho) já cadastrados e sugere a média. Só uma
  // sugestão clicável, nunca preenche sozinho — preço é decisão de
  // negócio, não algo pra automatizar sem confirmação.
  const [suggestionState, setPriceSuggestion] = useState<number | null>(null);
  const priceSuggestion = isEdit || !category ? null : suggestionState;
  useEffect(() => {
    if (isEdit || !category) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        // Só filtro de igualdade (categoria), sem orderBy misto — não
        // precisa de índice composto novo no Firestore.
        const snap = await getDocs(query(collection(db, 'products'), where('category', '==', category), fbLimit(40)));
        if (cancelled) return;
        // Preço da loja física: no interno de cada produto (lib/catalog/productInternal).
        const internal = await loadInternalStorePrices(snap.docs.map(d => d.id));
        if (cancelled) return;
        const sameSizePrices: number[] = [];
        const anyPrices: number[] = [];
        snap.forEach(d => {
          const data = d.data();
          const base = savedStorePrice(data, internal.get(d.id)) ?? data.price;
          if (typeof base !== 'number' || base <= 0) return;
          anyPrices.push(base);
          if (data.variants?.[0]?.size === size) sameSizePrices.push(base);
        });
        const pool = sameSizePrices.length > 0 ? sameSizePrices : anyPrices;
        if (pool.length === 0) {
          setPriceSuggestion(null);
          return;
        }
        setPriceSuggestion(Math.round(pool.reduce((a, b) => a + b, 0) / pool.length));
      } catch {
        if (!cancelled) setPriceSuggestion(null);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [category, size, isEdit]);

  return { suggestionState, setPriceSuggestion, priceSuggestion };
}
