import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { IconCheck } from '@/components/ui/Icon';
import { addCartLine } from '@/lib/cart/addCartLine';
import { pillowcaseMatches, pillowcaseSku, pillowcasesOf, sheetsWithoutPillowcase } from '@/lib/cart/pillowcaseMatches';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

import type { CartModel } from './cartModel';

interface Offer {
  products: Product[];
  stock: Record<string, number>;
}

async function loadOffer(sheets: CartModel['items']): Promise<Offer> {
  const catalog = await loadCatalog();
  const skus = pillowcasesOf(catalog).slice(0, 30).map(pillowcaseSku);
  if (!skus.length) return { products: [], stock: {} };
  const res = await fetch(`/api/stock?skus=${encodeURIComponent(skus.join(','))}`);
  const stock = res.ok ? ((await res.json()) as Record<string, number>) : {};
  return { products: pillowcaseMatches(sheets, catalog, stock), stock };
}

/**
 * Fronha para quem leva só lençol: ele vai sem fronha no pacote. Embaixo da
 * lista no computador e, no celular, depois do "Finalizar compra", para não
 * ficar no caminho de quem já decidiu. Depois de aparecer, fica: a fronha
 * posta aqui vira "No carrinho", sem a tela pular nem o foco se perder.
 */
export function PillowcaseOffer({ f }: { f: CartModel }) {
  const { items, productMap, user } = f;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const sheets = sheetsWithoutPillowcase(items, id => productMap[id]?.category);
  const wanted = sheets.length > 0;

  useEffect(() => {
    if (!wanted || offer) return;
    let alive = true;
    loadOffer(sheets)
      .then(o => {
        if (alive) setOffer(o);
      })
      .catch(() => {}); // sem sugestão: o carrinho segue igual
    return () => {
      alive = false;
    };
  }, [wanted, offer]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user || !offer?.products.length) return null;

  async function add(p: Product) {
    if (!user || adding) return;
    setAdding(p.id);
    setFailed(false);
    try {
      const sku = pillowcaseSku(p);
      await addCartLine({ uid: user.uid, product: p, variant: p.variants[0], qty: 1, stock: offer?.stock[sku] ?? 0 });
    } catch {
      setFailed(true);
    } finally {
      setAdding(null);
    }
  }

  return (
    <section aria-labelledby="oferta-fronha" className="animate-fade-in md:col-start-1">
      <h2 id="oferta-fronha" className="font-display text-xl font-normal text-ink">
        Fronha para combinar
      </h2>
      <p className="mt-1 text-[13px] text-mid">O lençol vai sem fronha.</p>
      <ul className="mt-3 divide-y divide-mist/70">
        {offer.products.map(p => {
          const inCart = items.some(i => i.sku === pillowcaseSku(p));
          return (
            <li key={p.id} className="flex items-center gap-4 py-3">
              <Link
                href={`/produtos/${p.id}`}
                className="group flex min-w-0 flex-1 items-center gap-4 text-ink transition-colors hover:text-clay"
              >
                <span className="border relative block h-16 w-14 shrink-0 overflow-hidden rounded-xl border-mist/60 bg-warm">
                  {p.images?.[0] && <Image src={p.images[0]} alt="" fill sizes="56px" className="object-cover" />}
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm leading-snug font-semibold">{p.name}</span>
                  <span className="tabular-nums mt-0.5 block text-[13px] text-mid">{formatCurrency(p.price)}</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  if (!inCart) void add(p);
                }}
                aria-disabled={inCart || !!adding || undefined}
                aria-busy={adding === p.id || undefined}
                aria-label={inCart ? `${p.name} no carrinho` : `Adicionar ${p.name}`}
                className={`border inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition-[background-color,border-color,color,scale] duration-150 ${inCart ? 'cursor-default border-transparent text-mid' : 'border-ink text-ink hover:bg-ink hover:text-paper active:scale-[0.97]'}`}
              >
                {inCart && <IconCheck size={14} />}
                {inCart ? 'No carrinho' : 'Adicionar'}
                {adding === p.id && <span aria-hidden="true" className="spinner-sm" />}
              </button>
            </li>
          );
        })}
      </ul>
      <p role="status" className={failed ? 'mt-2 text-[13px] text-red-700 dark:text-red-300' : 'sr-only'}>
        {failed ? 'Não deu para adicionar. Verifique a conexão e tente de novo.' : ''}
      </p>
    </section>
  );
}
