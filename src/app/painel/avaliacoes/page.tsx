'use client';

import { collection, onSnapshot, orderBy, query, limit } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { PanelSkeleton } from '@/components/panel/PanelSkeleton';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconStar } from '@/components/ui/Icon';
import { loadCatalog } from '@/lib/catalog/catalog.client';
import { db } from '@/lib/firebase/db';
import { emptyGate, WAIT_FOR_SERVER } from '@/lib/firebase/snapshot.server';
import { callApi } from '@/lib/platform/callApi';
import type { Review } from '@/types';

import { ReviewCard } from './ReviewCard';

const PAGE = 50;

export default function ReviewsPage() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [pageSize, setPageSize] = useState(PAGE);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // A avaliação some da lista sem barulho: a frase confirma que foi apagada.
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const gate = emptyGate(() => {
      setLoadError(true);
    });
    const stop = onSnapshot(
      query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(pageSize)),
      WAIT_FOR_SERVER,
      snap => {
        if (gate.holds(snap.empty, snap)) return;
        setReviews(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Review));
        setLoadError(false);
      },
      err => {
        console.error('[avaliacoes] onSnapshot:', err);
        setLoadError(true);
      },
    );
    return () => {
      gate.stop();
      stop();
    };
  }, [pageSize]);

  // De qual produto é cada avaliação. Sem o catálogo, a lista abre igual.
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    loadCatalog()
      .then(all => setNames(Object.fromEntries(all.map(p => [p.id, p.name]))))
      .catch(() => {});
  }, []);

  async function reply(r: Review, text: string): Promise<string | undefined> {
    setNotice('');
    try {
      const { res, data } = await callApi(`/api/reviews?id=${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        body: { text },
      });
      if (!res.ok) return data.error || 'Não foi possível salvar. Tente de novo.';
      setNotice(text ? 'Resposta publicada na página do produto.' : 'Resposta apagada.');
      return undefined;
    } catch {
      return 'Não foi possível salvar. Verifique a internet e tente de novo.';
    }
  }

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
  if (reviews === null) return <PanelSkeleton rows={4} />;

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-normal text-ink">Avaliações</h1>
        <p className="mt-1 text-[15px] text-faint sm:text-[13px]">
          O que os clientes escreveram nos produtos. Responder ajuda quem está em dúvida. Apague só o que for ofensivo
          ou spam.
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
            className="min-h-12 shrink-0 rounded-lg px-3 text-[15px] font-medium opacity-75 hover:opacity-100 sm:text-[13px]"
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
            <ReviewCard
              key={r.id}
              review={r}
              productName={names[r.productId]}
              deleting={busyId === r.id}
              onDelete={() => remove(r)}
              onReply={text => reply(r, text)}
            />
          ))}
        </ul>
      )}

      {reviews.length >= pageSize && (
        <button
          type="button"
          onClick={() => setPageSize(n => n + PAGE)}
          className="border border-mist bg-paper mt-4 min-h-12 w-full rounded-xl text-[15px] font-semibold text-mid transition-colors hover:bg-warm hover:text-ink sm:text-[12px]"
        >
          Carregar mais avaliações
        </button>
      )}
    </div>
  );
}
