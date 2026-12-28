'use client';
import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { IconStarSolid } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import { addToSummary, type ReviewSummary } from '@/lib/catalog/reviewSummary';
import type { PublicReview } from '@/lib/catalog/types';
import { loadFirestore } from '@/lib/firebase/lazyDb';
import { callApi } from '@/lib/platform/callApi';
import { userMessage } from '@/lib/platform/userMessage';
import { formatDate } from '@/lib/utils/format';
import type { Order } from '@/types';

import { StarRating } from './StarRating';

const PAGE = 6;

// O que cada nota quer dizer, embaixo das estrelas: quem escolhe vê na hora
// o que está dizendo (e o leitor de tela ouve junto com a nota).
const RATING_WORDS = ['', 'Não gostei', 'Podia ser melhor', 'Bom', 'Muito bom', 'Adorei'];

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

export function ProductReviews({ productId, initialReviews, initialSummary }: Props) {
  // Quem comprou sem cadastro também avalia (o pedido entregue é dele).
  const { buyer: user } = useAuth();
  const [reviews, setReviews] = useState(initialReviews);
  const [summary, setSummary] = useState(initialSummary);
  const [eligibleState, setEligibleOrderId] = useState<string | null>(null);
  const eligibleOrderId = user ? eligibleState : null;
  const [formOpen, setFormOpen] = useState(false);
  // Sem nota escolhida: começar em 5 puxava a nota para cima sem a pessoa decidir.
  const [rating, setRating] = useState(0);
  // Já avaliou este produto (todas as compras dele): diz isso em vez de nada.
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [sort, setSort] = useState<Sort>('recentes');
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  // Lista longa (até 100) aparecia inteira de uma vez: começa com as
  // mais recentes e cresce no "Ver mais".
  const [visible, setVisible] = useState(PAGE);
  // Foco acompanha o formulário: abrir leva às estrelas, cancelar volta ao
  // botão "Avaliar produto" (antes os dois sumiam e o foco ia para o topo).
  const firstStarRef = useRef<HTMLButtonElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const [focusTarget, setFocusTarget] = useState<'form' | 'open' | 'done' | null>(null);
  useEffect(() => {
    if (focusTarget === 'form') firstStarRef.current?.focus();
    if (focusTarget === 'open') openBtnRef.current?.focus();
    if (focusTarget === 'done') doneRef.current?.focus();
  }, [focusTarget]);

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
      const { db, collection, query, where, getDocs } = await loadFirestore();
      const [ordersSnap, myReviewsSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), where('userId', '==', user.uid), where('status', '==', 'delivered'))),
        getDocs(query(collection(db, 'reviews'), where('userId', '==', user.uid), where('productId', '==', productId))),
      ]);
      if (cancelled) return;
      const alreadyReviewedOrderIds = new Set(myReviewsSnap.docs.map(d => d.data().orderId as string));
      const candidate = ordersSnap.docs
        .map(d => ({ id: d.id, ...d.data() }) as Order)
        .find(o => o.items.some(it => it.productId === productId) && !alreadyReviewedOrderIds.has(o.id));
      setEligibleOrderId(candidate?.id ?? null);
      setAlreadyReviewed(!candidate && myReviewsSnap.size > 0);
      // Veio pelo "Avaliar" do pedido ou do e-mail (#avaliar): o formulário
      // já abre, sem precisar achar o botão.
      if (candidate && window.location.hash === '#avaliar') {
        setFormOpen(true);
        setFocusTarget('form');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, productId]);

  async function handleSubmit() {
    if (!eligibleOrderId) return;
    if (!rating) {
      setError('Toque numa das estrelas para dar sua nota.');
      firstStarRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const { res, data } = await callApi<{ id: string; userName: string }>('/api/reviews', {
        method: 'POST',
        body: { orderId: eligibleOrderId, productId, rating, comment },
      });
      if (!res.ok) throw new Error(data.error ?? 'Erro ao enviar avaliação');
      setReviews(prev => [
        {
          id: data.id as string,
          productId,
          userName: data.userName ?? 'Você',
          rating: rating as PublicReview['rating'],
          comment,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setSummary(prev => addToSummary(prev, rating));
      setEligibleOrderId(null);
      setAlreadyReviewed(true);
      setFormOpen(false);
      setDone(true);
      setFocusTarget('done');
    } catch (err) {
      setError(userMessage(err, 'Erro ao enviar avaliação'));
    } finally {
      setSubmitting(false);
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

            {alreadyReviewed && !done && (
              <p className="border-mist mt-6 border-t pt-6 text-[13px] leading-relaxed text-mid">
                Você já avaliou este produto. Obrigado por contar o que achou.
              </p>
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
                Obrigado! Sua avaliação foi publicada.
              </div>
            )}

            {formOpen && (
              <div className="border border-mist mb-8 animate-fade-in rounded-2xl px-5 py-5 sm:px-6 sm:py-6">
                <p id="sua-nota" className="mb-1 text-[14px] font-semibold text-ink">
                  Sua nota
                </p>
                {/* Grupo de opção única (uma nota): o leitor de tela diz
                    "3 estrelas, selecionado, 3 de 5". */}
                <div
                  role="radiogroup"
                  aria-labelledby="sua-nota"
                  aria-describedby="sua-nota-texto"
                  className="-ml-2 flex items-center"
                  onMouseLeave={() => setHoverRating(0)}
                >
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      ref={n === 1 ? firstStarRef : undefined}
                      type="button"
                      role="radio"
                      aria-checked={rating === n}
                      // Sem nota ainda: a primeira estrela recebe o Tab.
                      tabIndex={rating ? (rating === n ? 0 : -1) : n === 1 ? 0 : -1}
                      onClick={() => {
                        setRating(n);
                        setError('');
                      }}
                      onKeyDown={e => {
                        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
                        if (!step) return;
                        e.preventDefault();
                        const next = Math.min(5, Math.max(1, (rating || (step > 0 ? 0 : 6)) + step));
                        setRating(next);
                        setError('');
                        (e.currentTarget.parentElement?.children[next - 1] as HTMLElement | undefined)?.focus();
                      }}
                      onMouseEnter={() => setHoverRating(n)}
                      aria-label={`${n} estrela${n > 1 ? 's' : ''}`}
                      className="rounded-full p-2 transition-[scale] duration-150 ease-out active:scale-90 motion-reduce:active:scale-100"
                    >
                      <IconStarSolid
                        size={32}
                        fill={(hoverRating || rating) >= n ? '#b45744' : 'none'}
                        stroke={(hoverRating || rating) >= n ? '#b45744' : 'currentColor'}
                        strokeWidth="1.5"
                        className="text-mist-d transition-colors duration-150"
                      />
                    </button>
                  ))}
                </div>
                <p id="sua-nota-texto" className="mb-5 min-h-5 text-[13px] text-mid">
                  {RATING_WORDS[hoverRating || rating] || 'Toque nas estrelas: 1 é não gostei, 5 é adorei.'}
                </p>
                <label htmlFor="avaliacao-comentario" className="mb-2 block text-[14px] font-semibold text-ink">
                  Comentário <span className="font-normal text-mid">(opcional)</span>
                </label>
                <textarea
                  id="avaliacao-comentario"
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder="Conte como foi sua experiência: maciez, caimento no colchão, cor"
                  className="border bg-paper w-full resize-none rounded-xl border-mist-d px-4 py-3 text-[14px] text-ink transition-colors placeholder:text-faint focus:border-ink focus:outline-none"
                />
                {error && (
                  <p role="alert" className="mt-2 text-xs text-red-600">
                    {error}
                  </p>
                )}
                <div className="mt-4 flex items-center gap-4">
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="btn-clay min-h-11 px-5 py-2.5 text-xs font-semibold tracking-wide"
                  >
                    {/* Os dois textos ocupam o mesmo lugar: o botão não encolhe
                        ao virar "Enviando…" (e o "Cancelar" ao lado não pula). */}
                    <span className="grid">
                      <span className={`col-start-1 row-start-1 ${submitting ? 'invisible' : ''}`}>
                        Publicar avaliação
                      </span>
                      <span
                        aria-hidden={!submitting}
                        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${submitting ? '' : 'invisible'}`}
                      >
                        <span className="spinner h-3.5 w-3.5" />
                        Enviando…
                      </span>
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setFormOpen(false);
                      setFocusTarget('open');
                    }}
                    className="relative text-xs font-medium text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-ink"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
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
                  <li key={r.id} className="flex gap-4 py-6">
                    <span
                      aria-hidden="true"
                      className="font-display flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-clay/10 text-[1.05rem] text-clay"
                    >
                      {(r.userName || '?').trim().charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-4">
                        <p className="text-[14px] font-semibold text-ink">{r.userName}</p>
                        <p className="tabular-nums shrink-0 text-[11px] text-faint">
                          {r.createdAt ? formatDate(r.createdAt) : ''}
                        </p>
                      </div>
                      <StarRating value={r.rating} size={13} className="mt-1" />
                      {r.comment && (
                        <p className="mt-2.5 max-w-[65ch] text-[14px] leading-relaxed text-ink/80">{r.comment}</p>
                      )}
                    </div>
                  </li>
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
