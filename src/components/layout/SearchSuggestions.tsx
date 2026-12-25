'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { loadCatalog } from '@/lib/catalog/catalog.client';
import { foldText } from '@/lib/shared/text';
import { formatCurrency } from '@/lib/utils/format';
import type { Product } from '@/types';

/**
 * Sugestões enquanto a pessoa digita na busca do cabeçalho: produtos que
 * batem com o nome ou a categoria, com foto e preço. O catálogo é lido uma
 * vez só (na primeira letra), da API pública em cache, e fica em memória;
 * antes, a busca só fazia algo depois do Enter.
 */
function loadProducts(): Promise<Product[]> {
  return loadCatalog().catch(() => []);
}

export function SearchSuggestions({
  query,
  onPick,
  className = '',
}: {
  query: string;
  onPick: () => void;
  className?: string;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const term = foldText(query.trim());

  useEffect(() => {
    if (!term || products) return;
    let alive = true;
    loadProducts().then(p => {
      if (alive) setProducts(p);
    });
    return () => {
      alive = false;
    };
  }, [term, products]);

  if (!term) return null;
  const words = term.split(/\s+/);
  const matches = (products ?? [])
    .filter(p => {
      const hay = foldText(`${p.name} ${p.category}`);
      return words.every(w => hay.includes(w));
    })
    .slice(0, 5);

  // A página de busca acha erro de digitação e medida ("lencol kng",
  // "158x198"); a sugestão só confere as letras. Por isso a última linha
  // sempre leva à busca completa: antes "Nenhum produto com..." parecia o
  // fim da linha, e a pessoa nem apertava Enter.
  const all = (
    <Link
      href={`/produtos?q=${encodeURIComponent(query.trim())}`}
      onClick={onPick}
      className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 text-[13px] font-medium text-ink transition-colors hover:bg-warm focus-visible:bg-warm"
    >
      <span className="min-w-0 truncate">
        {matches.length === 0 ? <>Buscar “{query.trim()}” no catálogo</> : <>Ver todos os resultados</>}
      </span>
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 text-faint"
      >
        <path d="M5 12h14M13 6l6 6-6 6" />
      </svg>
    </Link>
  );

  return (
    <div className={className}>
      {products === null ? (
        <p className="px-4 py-3 text-[13px] text-faint" role="status">
          Buscando…
        </p>
      ) : matches.length === 0 ? (
        <>
          <p className="px-4 pt-3 pb-1 text-[13px] text-mid" role="status">
            Nenhuma sugestão para “{query.trim()}”.
          </p>
          {all}
        </>
      ) : (
        <>
          <ul aria-label="Sugestões" className="pt-1.5">
            {matches.map(p => (
              <li key={p.id}>
                <Link
                  href={`/produtos/${p.id}`}
                  onClick={onPick}
                  className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-warm focus-visible:bg-warm"
                >
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-warm">
                    {p.images?.[0] && <SuggestionPhoto src={p.images[0]} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-ink/75">
                      <Highlight text={p.name} words={words} />
                    </span>
                    <span className="block text-[11px] text-faint">{p.category}</span>
                  </span>
                  <span className="tabular-nums shrink-0 text-[13px] font-semibold text-ink">
                    {formatCurrency(p.price)}
                  </span>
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

/**
 * O pedaço do nome que bate com o que a pessoa digitou fica em negrito
 * ("len" marca "Len" em "Lençol"), sem acento contar: o olho acha na hora
 * por que aquela sugestão apareceu.
 */
function Highlight({ text, words }: { text: string; words: string[] }) {
  // Letra a letra, para a posição no nome sem acento ser a mesma do original.
  const chars = [...text];
  const folded = chars.map(ch => foldText(ch));
  if (folded.some(f => f.length !== 1)) return <>{text}</>;
  const hay = folded.join('');
  const on = new Array<boolean>(chars.length).fill(false);
  for (const w of words) {
    if (!w) continue;
    for (let i = hay.indexOf(w); i >= 0; i = hay.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
  }
  const parts: Array<{ t: string; on: boolean }> = [];
  chars.forEach((ch, i) => {
    const last = parts[parts.length - 1];
    if (last && last.on === on[i]) last.t += ch;
    else parts.push({ t: ch, on: on[i] });
  });
  return (
    <>
      {parts.map((p, i) =>
        p.on ? (
          <mark key={i} className="bg-transparent font-semibold text-ink">
            {p.t}
          </mark>
        ) : (
          <span key={i}>{p.t}</span>
        ),
      )}
    </>
  );
}

/**
 * Foto da sugestão: a que ainda está baixando entra com fade, sem surgir seca.
 * Não é o ui/Thumb: este passa toda foto pelo next/image, inclusive as do
 * próprio site (/public), que o ui/Thumb mostra como <img> comum.
 */
function SuggestionPhoto({ src }: { src: string }) {
  const [waiting, setWaiting] = useState(false);
  return (
    <Image
      src={src}
      alt=""
      fill
      sizes="44px"
      ref={el => {
        if (el && !el.complete) setWaiting(true);
      }}
      onLoad={() => setWaiting(false)}
      onError={() => setWaiting(false)}
      className={`object-cover transition-opacity duration-200 ease-out ${waiting ? 'opacity-0' : ''}`}
    />
  );
}
