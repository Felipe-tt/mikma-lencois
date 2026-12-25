import type { GoogleRating } from '@/lib/content/types';

/**
 * Nota da loja no Google Maps (perfil da empresa), com os dados da Places
 * API e a atribuição "Google Maps" que os termos dela pedem. A nota vem do
 * banco (settings/googleRating), gravada todo dia pelo workflow; o selo não
 * carrega nada de fora.
 */

/** Logo "G" do Google, cores oficiais. */
function GoogleG() {
  return (
    <svg viewBox="0 0 256 262" aria-hidden="true" className="h-5 w-5 shrink-0">
      <path
        fill="#4285F4"
        d="M255.878 133.451c0-10.734-.871-18.567-2.756-26.69H130.55v48.448h71.947c-1.45 12.04-9.283 30.172-26.69 42.356l-.244 1.622 38.755 30.023 2.685.268c24.659-22.774 38.875-56.282 38.875-96.027"
      />
      <path
        fill="#34A853"
        d="M130.55 261.1c35.248 0 64.839-11.605 86.453-31.622l-41.196-31.913c-11.024 7.688-25.82 13.055-45.257 13.055-34.523 0-63.824-22.773-74.269-54.25l-1.531.13-40.298 31.187-.527 1.465C35.393 231.798 79.49 261.1 130.55 261.1"
      />
      <path
        fill="#FBBC05"
        d="M56.281 156.37c-2.756-8.123-4.351-16.827-4.351-25.82 0-8.994 1.595-17.697 4.206-25.82l-.073-1.73L15.26 71.312l-1.335.635C5.077 89.644 0 109.517 0 130.55s5.077 40.905 13.925 58.602z"
      />
      <path
        fill="#EB4335"
        d="M130.55 50.479c24.514 0 41.05 10.589 50.479 19.438l36.844-35.974C195.245 12.91 165.798 0 130.55 0 79.49 0 35.393 29.301 13.925 71.947l42.211 32.783c10.59-31.477 39.891-54.251 74.414-54.251"
      />
    </svg>
  );
}

const STAR = 'M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z';

/** Cinco estrelas preenchidas até a nota (4,6 enche 4 e 60% da quinta). */
function Stars({ rating }: { rating: number }) {
  return (
    <span aria-hidden="true" className="flex gap-px">
      {[0, 1, 2, 3, 4].map(i => {
        const fill = Math.max(0, Math.min(1, rating - i));
        return (
          <svg key={i} viewBox="0 0 20 20" className="h-3 w-3">
            <path d={STAR} fill="#DADCE0" />
            <path d={STAR} fill="#FBBC04" style={{ clipPath: `inset(0 ${100 - fill * 100}% 0 0)` }} />
          </svg>
        );
      })}
    </span>
  );
}

const formatRating = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function GoogleRatingBadge({ rating }: { rating: GoogleRating }) {
  const reviewCount = `${rating.count.toLocaleString('pt-BR')} ${rating.count === 1 ? 'avaliação' : 'avaliações'}`;
  return (
    <a
      href={rating.url}
      target="_blank"
      rel="noopener noreferrer"
      className="bg-white flex h-10 items-center gap-2.5 rounded-md px-3 text-[#202124] shadow-[0_1px_2px_rgb(0_0_0/0.25)] transition-shadow hover:shadow-[0_2px_8px_rgb(0_0_0/0.35)]"
    >
      <GoogleG />
      <span className="flex flex-col leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="text-[14px] font-medium">
            {formatRating(rating.rating)}
            <span className="sr-only"> de 5,</span>
          </span>
          <Stars rating={rating.rating} />
        </span>
        <span className="text-[10.5px] text-[#5F6368]">
          {reviewCount} · Google Maps<span className="sr-only"> (abre o perfil da loja)</span>
        </span>
      </span>
    </a>
  );
}
