'use client';
import { collection, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';

interface InventoryDoc {
  id: string;
  productId: string;
  productName?: string;
  sku?: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
}

/**
 * Estoque ao vivo para as telas do painel, com o nome do produto e o nome
 * da cor como foi cadastrado no produto (o estoque só guarda o código e
 * mostrava "Off-White" num lençol "Branco"). Ordenado pelo nome.
 *
 * O callback é async e busca o nome de cada produto; sem o try/catch, uma
 * busca que falhasse rejeitava a promise do callback e o loading nunca
 * acabava. O nome é enfeite: se não vier, cai para o id.
 */
export function useInventoryItems<T extends InventoryDoc>(tag: string) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const nameCache = useRef<Record<string, string>>({});
  const colorCache = useRef<Record<string, string>>({});
  const imageCache = useRef<Record<string, string>>({});
  const categoryCache = useRef<Record<string, string>>({});

  useEffect(() => {
    // Aparelho novo com sinal ruim: o vazio dele não é "nenhum produto no estoque".
    const gate = emptyGate(() => {
      setLoadError(true);
      setLoading(false);
    });
    const unsub = onSnapshot(
      collection(db, 'inventory'),
      WAIT_FOR_SERVER,
      async snap => {
        if (gate.holds(snap.empty, snap)) return;
        const data = snap.docs.map(d => ({ id: d.id, ...d.data() }) as T);
        try {
          const uncachedIds = Array.from(new Set(data.map(i => i.productId))).filter(id => !nameCache.current[id]);
          await Promise.all(
            uncachedIds.map(async pid => {
              const pdoc = await getDoc(doc(db, 'products', pid));
              nameCache.current[pid] = pdoc.exists() ? (pdoc.data().name as string) : pid;
              imageCache.current[pid] = pdoc.exists() ? ((pdoc.data().images as string[] | undefined)?.[0] ?? '') : '';
              categoryCache.current[pid] = pdoc.exists() ? String(pdoc.data().category ?? '') : '';
              for (const v of (pdoc.exists() ? (pdoc.data().variants ?? []) : []) as Array<{
                id?: string;
                colorName?: string;
              }>) {
                if (v.id && v.colorName) colorCache.current[`${pid}_${v.id}`] = v.colorName;
              }
            }),
          );
        } catch (err) {
          console.error(`[${tag}] nomes de produto:`, err);
        }
        setItems(
          data
            .map(i => {
              const colorName = colorCache.current[i.sku || i.id] || i.variant?.colorName;
              return {
                ...i,
                productName: nameCache.current[i.productId] ?? i.productId,
                productImage: imageCache.current[i.productId] ?? '',
                productCategory: categoryCache.current[i.productId] ?? '',
                variant: colorName ? { ...i.variant, colorName } : i.variant,
              };
            })
            .sort((a, b) => (a.productName || '').localeCompare(b.productName || '')),
        );
        setLoadError(false);
        setLoading(false);
      },
      err => {
        console.error(`[${tag}] onSnapshot:`, err);
        setLoadError(true);
        setLoading(false);
      },
    );
    return () => {
      gate.stop();
      unsub();
    };
  }, [tag]);

  return { items, loading, loadError };
}
