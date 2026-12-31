'use client';

import { useEffect, useState } from 'react';

import { readShopProducts } from '@/lib/catalog/shopProducts.client';

// Uma leitura por produto na visita: a lista de pedidos repete os mesmos.
const reads = new Map<string, Promise<boolean>>();

function isHidden(id: string): Promise<boolean> {
  let read = reads.get(id);
  if (!read) {
    read = readShopProducts([id]).then(([p]) => !p.active);
    read.catch(() => reads.delete(id));
    reads.set(id, read);
  }
  return read;
}

/**
 * Dos produtos dados, os que saíram do site: a página deles não abre mais,
 * e o "Avaliar" do pedido levava a "página não encontrada". Sem resposta
 * (ou `on` falso), nenhum conta como fora.
 */
export function useHiddenProducts(ids: string[], on = true): Set<string> {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const key = on ? [...new Set(ids)].join(',') : '';
  useEffect(() => {
    if (!key) return;
    let current = true;
    const list = key.split(',');
    Promise.all(list.map(id => isHidden(id).catch(() => false))).then(flags => {
      if (current && flags.includes(true)) setHidden(new Set(list.filter((_, i) => flags[i])));
    });
    return () => {
      current = false;
    };
  }, [key]);
  return hidden;
}
