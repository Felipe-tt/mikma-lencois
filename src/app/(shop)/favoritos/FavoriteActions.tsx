'use client';
import Link from 'next/link';
import { useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { IconCheckDraw } from '@/components/ui/Icon';
import { addCartLine } from '@/lib/cart/addCartLine';
import type { Product } from '@/types';

/** Estoque livre por SKU; undefined enquanto a consulta não volta. */
export type StockMap = Record<string, number> | undefined;

const ROW = 'mt-2 flex min-h-11 items-center';
const BTN =
  'border inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-[background-color,border-color,color,scale] duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100';

/**
 * O próximo passo de cada favorito, embaixo do cartão: esgotado leva ao
 * "avise-me"; com um tamanho só e estoque, põe no carrinho aqui mesmo;
 * com tamanhos ou fronhas para escolher, leva à página para escolher.
 */
export function FavoriteActions({ product, stock }: { product: Product; stock: StockMap }) {
  const { user } = useAuth();
  const [state, setState] = useState<'idle' | 'adding' | 'added'>('idle');
  const [error, setError] = useState('');

  // Mesma altura do botão enquanto o estoque não chega: nada pula.
  if (!stock) return <div aria-hidden="true" className={`${ROW} rounded-full bg-warm motion-safe:animate-pulse`} />;

  const levels = product.variants.map(v => ({ v, n: stock[`${product.id}_${v.id}`] ?? 0 }));
  const href = `/produtos/${product.id}`;

  if (levels.every(l => l.n === 0)) {
    return (
      <div className={`${ROW} justify-between gap-2`}>
        <span className="text-[12.5px] text-mid">Esgotado</span>
        <Link
          href={`${href}#avise-me`}
          className="relative inline-flex min-h-11 items-center text-[13px] font-semibold text-clay underline decoration-clay/40 underline-offset-4 transition-colors hover:text-clay-d"
        >
          Avise-me
        </Link>
      </div>
    );
  }

  // Jogo de cama tem a escolha das fronhas; mais de um tamanho, a do tamanho.
  // Estoque desconhecido (a consulta falhou): a página do produto decide.
  const unknown = levels.some(l => l.n < 0);
  const direct = !unknown && product.variants.length === 1 && product.category !== 'Jogos de cama';
  if (!direct) {
    return (
      <div className={ROW}>
        <Link href={href} className={`${BTN} border-mist-d text-ink hover:border-ink`}>
          {unknown ? 'Ver produto' : product.variants.length > 1 ? 'Escolher tamanho' : 'Ver opções'}
        </Link>
      </div>
    );
  }

  async function add() {
    if (!user || state === 'adding') return;
    if (!navigator.onLine) {
      setError('Sem internet. Tente de novo quando voltar.');
      return;
    }
    setState('adding');
    setError('');
    try {
      const n = await addCartLine({ uid: user.uid, product, variant: levels[0].v, qty: 1, stock: levels[0].n });
      if (n === 0) {
        setError('Todo o estoque já está no seu carrinho.');
        setState('idle');
      } else setState('added');
    } catch {
      setError('Não deu para adicionar. Tente de novo.');
      setState('idle');
    }
  }

  return (
    <div>
      <div className={ROW}>
        {state === 'added' ? (
          <Link
            href="/carrinho"
            className={`${BTN} border-emerald-700/30 bg-emerald-50 text-emerald-800 hover:border-emerald-700/60 dark:bg-emerald-500/10 dark:text-emerald-300`}
          >
            <IconCheckDraw size={14} strokeWidth={2.5} />
            Ver no carrinho
          </Link>
        ) : (
          <button
            type="button"
            onClick={add}
            aria-disabled={state === 'adding'}
            className={`${BTN} border-ink bg-ink text-paper hover:bg-ink/90 aria-disabled:cursor-progress`}
          >
            {/* Os dois textos no mesmo lugar: o botão não muda de tamanho. */}
            <span className="grid">
              <span className={`col-start-1 row-start-1 ${state === 'adding' ? 'invisible' : ''}`}>
                Adicionar ao carrinho
              </span>
              <span
                aria-hidden={state !== 'adding'}
                className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${state === 'adding' ? '' : 'invisible'}`}
              >
                <span className="spinner h-3.5 w-3.5" />
                Adicionando…
              </span>
            </span>
          </button>
        )}
      </div>
      <span role="status" className="sr-only">
        {state === 'added' ? `${product.name} adicionado ao carrinho` : ''}
      </span>
      {error && (
        <p role="alert" className="mt-1.5 text-[12px] leading-snug text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
