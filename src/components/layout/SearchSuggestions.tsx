'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { loadCatalog } from '@/lib/catalogClient';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';
import { foldText } from '@/lib/text';

/**
 * Sugestões enquanto a pessoa digita na busca do cabeçalho: produtos que
 * batem com o nome ou a categoria, com foto e preço. O catálogo é lido uma
 * vez só (na primeira letra), da API pública em cache, e fica em memória;
 * antes, a busca só fazia algo depois do Enter.
 */
function loadProducts(): Promise<Product[]> {
  return loadCatalog().catch(() => []);
}

export function SearchSuggestions({ query, onPick, className = '' }: { query: string; onPick: () => void; className?: string }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const term = foldText(query.trim());

  useEffect(() => {
    if (!term || products) return;
    let alive = true;
    loadProducts().then(p => { if (alive) setProducts(p); });
    return () => { alive = false; };
  }, [term, products]);

  if (!term) return null;
  const words = term.split(/\s+/);
  const matches = (products ?? [])
    .filter(p => { const hay = foldText(`${p.name} ${p.category}`); return words.every(w => hay.includes(w)); })
    .slice(0, 5);

  // A página de busca acha erro de digitação e medida ("lencol kng",
  // "158x198"); a sugestão só confere as letras. Por isso a última linha
  // sempre leva à busca completa: antes "Nenhum produto com..." parecia o
  // fim da linha, e a pessoa nem apertava Enter.
  const all = (
    <Link href={`/produtos?q=${encodeURIComponent(query.trim())}`} onClick={onPick}
      className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 text-[13px] font-medium text-ink transition-colors hover:bg-warm focus-visible:bg-warm">
      <span className="min-w-0 truncate">
        {matches.length === 0 ? <>Buscar “{query.trim()}” no catálogo</> : <>Ver todos os resultados</>}
      </span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-faint"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </Link>
  );

  return (
    <div className={className}>
      {products === null ? (
        <p className="px-4 py-3 text-[13px] text-faint" role="status">Buscando…</p>
      ) : matches.length === 0 ? (
        <>
          <p className="px-4 pt-3 pb-1 text-[13px] text-mid" role="status">Nenhuma sugestão para “{query.trim()}”.</p>
          {all}
        </>
      ) : (
        <>
          <ul aria-label="Sugestões" className="pt-1.5">
            {matches.map(p => (
              <li key={p.id}>
                <Link href={`/produtos/${p.id}`} onClick={onPick}
                  className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-warm focus-visible:bg-warm">
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-warm">
                    {p.images?.[0] && <Image src={p.images[0]} alt="" fill sizes="44px" className="object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{p.name}</span>
                    <span className="block text-[11px] text-faint">{p.category}</span>
                  </span>
                  <span className="tabular-nums shrink-0 text-[13px] font-semibold text-ink">{formatCurrency(p.price)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-mist mt-1.5 border-t">{all}</div>
        </>
      )}
    </div>
  );
}
