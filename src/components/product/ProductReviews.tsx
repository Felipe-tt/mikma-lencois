'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { useAuthModal } from '@/components/providers/AuthModalContext';
import { Select } from '@/components/ui/Select';
import { addToSummary, changeInSummary, type ReviewSummary } from '@/lib/catalog/reviewSummary';
import type { PublicReview } from '@/lib/catalog/types';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import type { Order, Review } from '@/types';

import { ReviewForm, type ReviewDraft } from './ReviewForm';
import { ReviewItem } from './ReviewItem';
import { StarRating } from './StarRating';

const PAGE = 6;

const onHashChange = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

type Sort = 'recentes' | 'melhores' | 'piores';
const SORT_OPTIONS: Array<{ value: Sort; label: string }> = [
  { value: 'recentes', label: 'Mais recentes' },
  { value: 'melhores', label: 'Melhores notas' },
  { value: 'piores', label: 'Piores notas' },
];

interface Props {
  productId: string;
  initialReviews: PublicReview[];
  /** De todas as avaliações; a lista pode vir só com as mais recentes. */
  initialSummary: ReviewSummary;
}

type MyReview = ReviewDraft & Pick<Review, 'orderId' | 'userName' | 'createdAt'>;

export function ProductReviews({ productId, initialReviews, initialSummary }: Props) {
  // Quem comprou sem cadastro também avalia (o pedido entregue é dele).
  const { buyer: user, loading: authLoading } = useAuth();
  const { requireAuth } = useAuthModal();
  // Veio do "Avaliar" do e-mail num aparelho sem login: a página parava no
  // resumo das notas, sem dizer que falta entrar.
  const cameToReview = useSyncExternalStore(
    onHashChange,
    () => window.location.hash === '#avaliar',
    () => false,
  );
  const [reviews, setReviews] = useState(initialReviews);
  const [summary, setSummary] = useState(initialSummary);
  const [eligibleState, setEligibleOrderId] = useState<string | null>(null);
  const eligibleOrderId = user ? eligibleState : null;
  const [formOpen, setFormOpen] = useState(false);
  // A avaliação que ele já fez deste produto (a mais nova): dá para mudar.
  const [mineState, setMine] = useState<MyReview | null>(null);
  const mine = user ? mineState : null;
  // Sem compra esperando avaliação, o formulário muda a que já existe.
  const editing = !eligibleOrderId;
  const [sort, setSort] = useState<Sort>('recentes');
  const [done, setDone] = useState('');
  // Não deu para ver se ele comprou: quem veio avaliar pode tentar de novo.
  const [checkFailed, setCheckFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Lista longa (até 100) aparecia inteira de uma vez: começa com as
  // mais recentes e cresce no "Ver mais".
  const [visible, setVisible] = useState(PAGE);
  // Foco acompanha o formulário: abrir leva às estrelas, cancelar volta ao
  // botão "Avaliar produto" (antes os dois sumiam e o foco ia para o topo).
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const [focusTarget, setFocusTarget] = useState<'form' | 'open' | 'done' | null>(null);
  useEffect(() => {
    if (focusTarget === 'open') openBtnRef.current?.focus();
    if (focusTarget === 'done') doneRef.current?.focus();
  }, [focusTarget]);

  const focusForm = focusTarget === 'form';

  const { count, average } = summary;
  // Ordem escolhida (das que vieram: as 100 mais recentes). Empate: a mais nova antes.
  const sorted =
    sort === 'recentes'
      ? reviews
      : [...reviews].sort(
          (a, b) =>
            (sort === 'melhores' ? b.rating - a.rating : a.rating - b.rating) ||
            (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
        );

  // Verifica se o usuário tem um pedido entregue com este produto que ainda não avaliou.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      // Do servidor: sem sinal, a cópia do aparelho vinha vazia, como se ele não
      // tivesse comprado.
      const { db, collection, query, where, getDocsFromServer } = await loadFirestore();
      const [ordersSnap, myReviewsSnap] = await Promise.all([
        getDocsFromServer(
          query(collection(db, 'orders'), where('userId', '==', user.uid), where('status', '==', 'delivered')),
        ),
        getDocsFromServer(
          query(collection(db, 'reviews'), where('userId', '==', user.uid), where('productId', '==', productId)),
        ),
      ]);
      if (cancelled) return;
      const alreadyReviewedOrderIds = new Set(myReviewsSnap.docs.map(d => d.data().orderId as string));
      const candidate = ordersSnap.docs
        .map(d => ({ id: d.id, ...d.data() }) as Order)
        .find(o => o.items.some(it => it.productId === productId) && !alreadyReviewedOrderIds.has(o.id));
      setEligibleOrderId(candidate?.id ?? null);
      const latest = myReviewsSnap.docs
        .map(d => d.data() as Review)
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0];
      setMine(
        latest
          ? {
              orderId: latest.orderId,
              userName: latest.userName,
              createdAt: latest.createdAt,
              rating: latest.rating,
              comment: latest.comment ?? '',
            }
          : null,
      );
      // Veio pelo "Avaliar" do pedido ou do e-mail (#avaliar): o formulário
      // já abre, sem precisar achar o botão.
      if (candidate && window.location.hash === '#avaliar') {
        setFormOpen(true);
        setFocusTarget('form');
      }
    })().catch(() => {
      if (!cancelled) setCheckFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [user, productId, attempt]);

  function finish(message: string) {
    setFormOpen(false);
    setDone(message);
    setFocusTarget('done');
  }

  async function publish({ rating, comment }: ReviewDraft) {
    if (!eligibleOrderId) return;
    try {
      const { res, data } = await callApi<{ id: string; userName: string }>('/api/reviews', {
        method: 'POST',
        body: { orderId: eligibleOrderId, productId, rating, comment },
      });
      if (!res.ok) throw new Error(data.error ?? 'Erro ao enviar avaliação');
      const userName = data.userName ?? 'Você';
      const createdAt = new Date().toISOString();
      setReviews(prev => [
        { id: data.id as string, productId, userName, rating: rating as PublicReview['rating'], comment, createdAt },
        ...prev,
      ]);
      setSummary(prev => addToSummary(prev, rating));
      setMine({ orderId: eligibleOrderId, userName, createdAt, rating, comment });
      setEligibleOrderId(null);
      finish('Obrigado! Sua avaliação foi publicada.');
    } catch (err) {
      return userMessage(err, 'Erro ao enviar avaliação');
    }
  }

  async function saveChange({ rating, comment }: ReviewDraft) {
    if (!mine) return;
    try {
      const { res, data } = await callApi<{ id: string }>('/api/reviews', {
        method: 'PUT',
        body: { orderId: mine.orderId, productId, rating, comment },
      });
      if (!res.ok) throw new Error(data.error ?? 'Erro ao salvar a mudança');
      const changed: PublicReview = {
        id: data.id as string,
        productId,
        userName: mine.userName,
        createdAt: mine.createdAt,
        rating: rating as PublicReview['rating'],
        comment,
        editedAt: new Date().toISOString(),
      };
      // A página pode estar uns minutos atrás do banco: a conta parte da nota
      // que está na tela. Fora da lista (só as mais recentes), entra na frente.
      const shown = reviews.find(r => r.id === changed.id);
      setReviews(shown ? reviews.map(r => (r === shown ? { ...r, ...changed } : r)) : [changed, ...reviews]);
      const counted = !!shown || summary.count > reviews.length;
      setSummary(
        counted ? changeInSummary(summary, shown?.rating ?? mine.rating, rating) : addToSummary(summary, rating),
      );
      setMine({ ...mine, rating, comment });
      finish('Pronto, sua avaliação foi atualizada.');
    } catch (err) {
      return userMessage(err, 'Erro ao salvar a mudança');
    }
  }

  // Distribuição por nota (5 → 1), pra barra de resumo.
  const distribution = [5, 4, 3, 2, 1].map(n => ({
    n,
    total: summary.distribution[n - 1],
  }));

  return (
    <section id="avaliacoes" className="border-mist border-t py-16 sm:py-20">
      <div className="container-shop">
        <div className="mb-10">
          <span className="eyebrow mb-3 block">Depoimentos</span>
          <h2 className="font-display text-[2rem] leading-none font-normal tracking-[-0.015em] text-ink sm:text-[2.4rem]">
            Avaliações
          </h2>
        </div>

        <div className="grid items-start gap-10 lg:grid-cols-[300px_1fr] lg:gap-16">
          {/* Resumo: média grande, estrelas e distribuição. Antes era uma
              linha solta no canto e a lista ocupava a largura toda. */}
          <aside
            id="avaliar"
            aria-label="Resumo das avaliações"
            className="border border-mist scroll-mt-24 rounded-2xl bg-warm/50 p-6 sm:p-7"
          >
            {count > 0 ? (
              <>
                <div className="flex items-end gap-3">
                  <p className="font-display tabular-nums text-[3.4rem] leading-[0.85] text-ink">
                    {average.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                  </p>
                  <div className="pb-1">
                    <StarRating value={average} size={15} />
                    <p className="mt-1 text-[12px] text-faint">
                      {count} avaliaç{count === 1 ? 'ão' : 'ões'}
                    </p>
                  </div>
                </div>
                <ul className="mt-6 flex flex-col gap-2" aria-label="Distribuição das notas">
                  {distribution.map(({ n, total }) => (
                    <li key={n} className="flex items-center gap-3 text-[12px] text-mid">
                      {/* Leitor de tela: "5 estrelas: 12" em vez de "5 12". */}
                      <span className="sr-only">
                        {n} {n === 1 ? 'estrela' : 'estrelas'}: {total}
                      </span>
                      <span aria-hidden="true" className="tabular-nums w-3 text-right">
                        {n}
                      </span>
                      <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist">
                        {/* Barra cheia encolhida (scaleX) em vez de largura. */}
                        <span
                          className="block h-full origin-left rounded-full bg-clay"
                          style={{ transform: `scaleX(${count ? total / count : 0})` }}
                        />
                      </span>
                      {/* Cabe "100" sem empurrar a barra. */}
                      <span aria-hidden="true" className="tabular-nums min-w-7 text-right text-faint">
                        {total}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="font-display text-[1.4rem] leading-tight text-ink">Ainda sem avaliações</p>
                <p className="mt-2 text-[13px] leading-relaxed text-mid">
                  Quem compra e recebe o produto pode contar o que achou aqui.
                </p>
              </>
            )}

            {cameToReview && !user && !authLoading && (
              <div className="border-mist mt-6 border-t pt-6">
                <p className="mb-3 text-[13px] leading-relaxed text-mid">
                  Para avaliar, entre com a conta que você usou na compra.
                </p>
                <button
                  onClick={() => requireAuth(() => {}, 'Entre para avaliar sua compra.')}
                  className="btn-clay min-h-11 w-full justify-center py-3 text-xs font-semibold tracking-wide"
                >
                  Entrar para avaliar
                </button>
              </div>
            )}

            {cameToReview && user && checkFailed && (
              <div className="border-mist mt-6 border-t pt-6">
                <p role="alert" className="mb-3 text-[13px] leading-relaxed text-mid">
                  Não deu para abrir a avaliação. Confira a internet.
                </p>
                <button
                  onClick={() => {
                    setCheckFailed(false);
                    setAttempt(n => n + 1);
                  }}
                  className="btn-clay min-h-11 w-full justify-center py-3 text-xs font-semibold tracking-wide"
                >
                  Tentar de novo
                </button>
              </div>
            )}

            {mine && editing && !formOpen && (
              <div className="border-mist mt-6 border-t pt-6">
                {!done && (
                  <p className="mb-3 text-[13px] leading-relaxed text-mid">
                    Você já avaliou este produto. Mudou de opinião?
                  </p>
                )}
                <button
                  ref={openBtnRef}
                  onClick={() => {
                    setDone('');
                    setFormOpen(true);
                    setFocusTarget('form');
                  }}
                  className="btn-outline min-h-11 w-full justify-center py-3 text-xs font-semibold tracking-wide"
                >
                  Mudar minha avaliação
                </button>
              </div>
            )}

            {/* CTA de avaliar (só se comprou, recebeu e ainda não avaliou) */}
            {eligibleOrderId && !formOpen && (
              <div className="border-mist mt-6 border-t pt-6">
                <p className="mb-3 text-[13px] leading-relaxed text-mid">
                  Você recebeu este produto. Conte para outros clientes o que achou.
                </p>
                <button
                  ref={openBtnRef}
                  onClick={() => {
                    setFormOpen(true);
                    setFocusTarget('form');
                  }}
                  className="btn-clay min-h-11 w-full justify-center py-3 text-xs font-semibold tracking-wide"
                >
                  Avaliar produto
                </button>
              </div>
            )}
          </aside>

          <div className="min-w-0">
            {done && (
              <div
                ref={doneRef}
                tabIndex={-1}
                role="status"
                className="border mb-8 animate-fade-in rounded-2xl border-emerald-200 bg-emerald-50 px-5 py-4 text-[13px] text-emerald-700 outline-none"
              >
                {done}
              </div>
            )}

            {formOpen && (
              <ReviewForm
                key={editing ? 'mudar' : 'nova'}
                initial={editing ? (mine ?? undefined) : undefined}
                autoFocus={focusForm}
                onSubmit={editing ? saveChange : publish}
                onCancel={() => {
                  setFormOpen(false);
                  setFocusTarget('open');
                }}
              />
            )}

            {reviews.length >= 3 && (
              <div className="mb-3 flex justify-end">
                <Select
                  value={sort}
                  onChange={v => {
                    setSort(v as Sort);
                    setVisible(PAGE);
                  }}
                  options={SORT_OPTIONS}
                  fitContentEnd
                  ariaLabel="Ordenar avaliações"
                  triggerClassName="h-11 text-[12.5px] text-ink border border-mist-d bg-paper pl-4 pr-3 cursor-pointer hover:bg-warm transition-colors rounded-full flex items-center justify-between gap-2 min-w-[150px]"
                />
              </div>
            )}
            {count > 0 && (
              <ul className="border-mist flex flex-col divide-y divide-mist border-t">
                {sorted.slice(0, visible).map(r => (
                  <ReviewItem key={r.id} review={r} />
                ))}
              </ul>
            )}
            {reviews.length > visible && (
              <button
                type="button"
                onClick={() => setVisible(v => v + PAGE)}
                className="border mt-6 min-h-11 rounded-full border-mist-d px-5 text-[13px] font-semibold text-ink transition-[background-color,border-color,scale] duration-150 hover:border-ink hover:bg-warm active:scale-[0.98]"
              >
                Ver mais avaliações ({reviews.length - visible})
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
