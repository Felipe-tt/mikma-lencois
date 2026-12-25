'use client';

import { collection, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { PainelSkeleton } from '@/components/painel/PainelSkeleton';
import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconStar } from '@/components/ui/Icon';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { formatDateTime } from '@/lib/utils/format';
import type { Review } from '@/types';

const PAGE = 50;

export default function AvaliacoesPage() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pageSize, setPageSize] = useState(PAGE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // A avaliação some da lista sem barulho: a frase confirma que foi apagada.
  const [notice, setNotice] = useState('');

  useEffect(() => {
    return onSnapshot(
      query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(pageSize)),
      snap => {
        setReviews(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Review));
        setLoadError(false);
      },
      err => {
        console.error('[avaliacoes] onSnapshot:', err);
        setLoadError(true);
      },
    );
  }, [pageSize]);

  async function remove(r: Review) {
    const { confirmed } = await confirmDialog({
      message: 'Apagar esta avaliação?',
      detail: 'Ela some da página do produto na hora. Não tem como desfazer.',
      confirmLabel: 'Apagar avaliação',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusyId(r.id);
    setError('');
    setNotice('');
    try {
      const { res, data } = await callApi(`/api/reviews?id=${encodeURIComponent(r.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(data.error);
      }
      setNotice(`Avaliação de ${r.userName} apagada. Ela já saiu da página do produto.`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Não foi possível apagar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  }

  if (loadError) {
    return (
      <PanelErrorState message="Não foi possível carregar as avaliações." onRetry={() => window.location.reload()} />
    );
  }
  if (reviews === null) return <PainelSkeleton rows={4} />;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Avaliações</h1>
        <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
          O que os clientes escreveram nos produtos. Apague só o que for ofensivo ou spam.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="border mb-4 flex items-center justify-between gap-3 rounded-lg border-emerald-200 bg-emerald-50 py-1 pr-1 pl-4 text-[15px] font-semibold text-emerald-800 motion-safe:animate-fade-down sm:text-[13px] dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice('')}
            className="min-h-11 shrink-0 rounded-lg px-3 text-[15px] font-medium opacity-75 hover:opacity-100 sm:text-[13px]"
          >
            Fechar
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="border mb-4 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-700 sm:text-[12px]"
        >
          {error}
        </div>
      )}

      {reviews.length === 0 ? (
        <div className="panel-card panel-empty">
          <span className="panel-empty-icon">
            <IconStar size={20} />
          </span>
          <p className="text-[15px] text-mid sm:text-[13px]">Nenhuma avaliação ainda.</p>
        </div>
      ) : (
        <ul className="panel-card divide-y divide-mist/70 overflow-hidden">
          {reviews.map(r => (
            <li key={r.id} className="flex items-start gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span
                    role="img"
                    className="text-[15px] tracking-[0.1em] text-amber-500 sm:text-[13px]"
                    aria-label={`${r.rating} de 5 estrelas`}
                  >
                    {'★'.repeat(r.rating)}
                    <span className="text-mist">{'★'.repeat(5 - r.rating)}</span>
                  </span>
                  <span className="text-[15px] font-semibold text-ink sm:text-[12px]">{r.userName}</span>
                  <span className="text-[13px] text-faint sm:text-[12px]">{formatDateTime(r.createdAt)}</span>
                </div>
                {r.comment ? (
                  <p className="text-[15px] leading-relaxed break-words text-mid sm:text-[13px]">{r.comment}</p>
                ) : (
                  <p className="text-[15px] text-faint italic sm:text-[12px]">Sem comentário</p>
                )}
                <Link
                  href={`/produtos/${r.productId}`}
                  target="_blank"
                  className="-my-1 inline-flex min-h-11 items-center text-[15px] font-semibold text-clay-d hover:text-clay sm:text-[13px] dark:text-clay"
                >
                  Ver o produto na loja
                </Link>
              </div>
              <button
                type="button"
                onClick={() => remove(r)}
                disabled={busyId === r.id}
                className="min-h-11 shrink-0 rounded-lg px-3 text-[15px] font-semibold text-red-700 transition-[background-color,color,transform] duration-150 hover:bg-red-50 hover:text-red-700 active:scale-[0.97] disabled:opacity-50 sm:text-[13px]"
              >
                {busyId === r.id ? 'Apagando…' : 'Apagar'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {reviews.length >= pageSize && (
        <button
          type="button"
          onClick={() => setPageSize(n => n + PAGE)}
          className="border border-mist bg-paper mt-4 min-h-11 w-full rounded-xl text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink sm:text-[12px]"
        >
          Carregar mais avaliações
        </button>
      )}
    </div>
  );
}
