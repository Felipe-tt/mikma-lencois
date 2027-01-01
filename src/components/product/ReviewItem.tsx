import type { PublicReview } from '@/lib/catalog/types';
import { formatDate } from '@/lib/utils/format';

import { StarRating } from './StarRating';

/** Uma avaliação na página do produto, com a resposta da loja embaixo. */
export function ReviewItem({ review: r }: { review: PublicReview }) {
  return (
    <li className="flex gap-4 py-6">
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
            {r.editedAt ? ' · editada' : ''}
          </p>
        </div>
        <StarRating value={r.rating} size={13} className="mt-1" />
        {r.comment && (
          <p className="mt-2.5 max-w-[65ch] text-[14px] leading-relaxed break-words whitespace-pre-line text-ink/80">
            {r.comment}
          </p>
        )}
        {r.reply && (
          <div className="mt-4 max-w-[65ch] rounded-xl bg-warm px-4 py-3">
            <p className="text-[13px] font-semibold text-ink">Resposta da Mikma</p>
            <p className="mt-1 text-[14px] leading-relaxed break-words whitespace-pre-line text-ink/80">
              {r.reply.text}
            </p>
          </div>
        )}
      </div>
    </li>
  );
}
