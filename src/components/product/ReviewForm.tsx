import { useEffect, useRef, useState } from 'react';

import { IconStarSolid } from '@/components/ui/Icon';

// O que cada nota quer dizer, embaixo das estrelas: quem escolhe vê na hora
// o que está dizendo (e o leitor de tela ouve junto com a nota).
const RATING_WORDS = ['', 'Não gostei', 'Podia ser melhor', 'Bom', 'Muito bom', 'Adorei'];

export interface ReviewDraft {
  rating: number;
  comment: string;
}

interface Props {
  /** Avaliação que já existe: o formulário abre preenchido e o botão salva a mudança. */
  initial?: ReviewDraft;
  /** Abrir leva às estrelas. */
  autoFocus: boolean;
  /** Devolve a mensagem de erro, ou nada se gravou (quem chama fecha o formulário). */
  onSubmit: (draft: ReviewDraft) => Promise<string | undefined>;
  onCancel: () => void;
}

/** Nota e comentário do cliente, para avaliar e para mudar a avaliação. */
export function ReviewForm({ initial, autoFocus, onSubmit, onCancel }: Props) {
  // Sem nota escolhida: começar em 5 puxava a nota para cima sem a pessoa decidir.
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState(initial?.comment ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const starsRef = useRef<HTMLDivElement>(null);
  const focusStars = () => starsRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  useEffect(() => {
    if (autoFocus) focusStars();
  }, [autoFocus]);

  async function submit() {
    if (!rating) {
      setError('Toque numa das estrelas para dar sua nota.');
      focusStars();
      return;
    }
    setSubmitting(true);
    setError('');
    const failure = await onSubmit({ rating, comment });
    if (!failure) return;
    setError(failure);
    setSubmitting(false);
  }

  return (
    <div className="border border-mist mb-8 animate-fade-in rounded-2xl px-5 py-5 sm:px-6 sm:py-6">
      <p id="sua-nota" className="mb-1 text-[14px] font-semibold text-ink">
        Sua nota
      </p>
      {/* Grupo de opção única (uma nota): o leitor de tela diz
                    "3 estrelas, selecionado, 3 de 5". */}
      <div
        ref={starsRef}
        role="radiogroup"
        aria-labelledby="sua-nota"
        aria-describedby="sua-nota-texto"
        className="-ml-2 flex items-center"
        onMouseLeave={() => setHoverRating(0)}
      >
        {[1, 2, 3, 4, 5].map(n => (
          <button
            key={n}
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
          onClick={submit}
          disabled={submitting}
          className="btn-clay min-h-11 px-5 py-2.5 text-xs font-semibold tracking-wide"
        >
          {/* Os dois textos ocupam o mesmo lugar: o botão não encolhe
                        ao virar "Enviando…" (e o "Cancelar" ao lado não pula). */}
          <span className="grid">
            <span className={`col-start-1 row-start-1 ${submitting ? 'invisible' : ''}`}>
              {initial ? 'Salvar mudanças' : 'Publicar avaliação'}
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
          onClick={onCancel}
          className="relative text-xs font-medium text-mid transition-colors after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-ink"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
