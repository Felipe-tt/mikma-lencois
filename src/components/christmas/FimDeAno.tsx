'use client';

import { useId, useMemo } from 'react';

import { parseBusinessHours, parseHolidayHours, HOLIDAY_TITLE } from '@/lib/content/businessHours';
import { useNow } from '@/lib/hooks/useClientOnly';
import { TIME_ZONE } from '@/lib/utils/format';

import { holidayNotice } from './fimDeAnoTexto';

/**
 * Horário de fim de ano na página inicial (editado no card "Modo Natal" do
 * painel), escrito como um bilhete na porta da loja (texto em
 * fimDeAnoTexto.ts). Sem linha do tempo nem legenda: frases curtas e, se
 * houver, a lista dos dias com horário diferente. Tudo depende de hoje,
 * então o texto só aparece depois de montar (o lugar fica reservado).
 */

interface Props {
  businessHours: string;
  holidayHours: string;
  timeZone?: string;
  whatsappHref?: string | null;
  /** Compras pelo site pausadas no painel ("Não estamos atendendo"). */
  salesPaused?: boolean;
}

export function FimDeAno({
  businessHours,
  holidayHours,
  timeZone = TIME_ZONE,
  whatsappHref,
  salesPaused = false,
}: Props) {
  const now = useNow();
  const headingId = useId();
  const holiday = useMemo(() => parseHolidayHours(holidayHours), [holidayHours]);
  const hours = useMemo(() => parseBusinessHours(businessHours, holidayHours), [businessHours, holidayHours]);

  // Antes de montar: o mesmo cartão, com o espaço do texto reservado.
  if (now === null) {
    return (
      <div aria-hidden="true" className="container-shop pt-6 sm:pt-8">
        <div className="min-h-[320px] rounded-2xl bg-warm/70 sm:min-h-[220px] lg:min-h-[200px]" />
      </div>
    );
  }
  const notice = holidayNotice(hours, new Date(now), timeZone, salesPaused);
  // Passou a volta das férias: some sozinho.
  if (!notice) return null;
  const note = holiday.note.trim();

  return (
    <section aria-labelledby={headingId} className="container-shop pt-6 sm:pt-8">
      <div className="rounded-2xl bg-warm/70 px-5 py-5 sm:px-7 sm:py-6 lg:flex lg:items-start lg:gap-12">
        <div className="min-w-0 lg:flex-1">
          <h2 id={headingId} className="font-display text-[1.3rem] leading-tight text-ink sm:text-[1.45rem]">
            {holiday.title.trim() || HOLIDAY_TITLE}
          </h2>
          {/* Primeiro o que vale agora, numa linha só; depois as férias e a volta. */}
          {notice.now && <p className="mt-2 text-[15px] leading-relaxed font-medium text-ink">{notice.now}</p>}
          {notice.season && (
            <p
              className={`${notice.now ? 'mt-1' : 'mt-2'} max-w-[62ch] text-[15px] leading-relaxed text-pretty text-ink/90`}
            >
              {notice.season}
            </p>
          )}
          <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-pretty text-mid">{notice.orders}</p>
          {(note || whatsappHref) && (
            <p className="mt-3 text-[14px] leading-relaxed text-mid">
              {note && <span>{note} </span>}
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center font-medium text-ink underline decoration-clay/50 decoration-2 underline-offset-4 transition-[text-decoration-color] duration-150 hover:decoration-clay sm:min-h-0"
                >
                  Combinar outro horário pelo WhatsApp
                </a>
              )}
            </p>
          )}
        </div>

        {/* Sem dias especiais: a folhinha do dia da volta ocupa o lado vazio. */}
        {notice.days.length === 0 && notice.back && (
          <div className="mt-5 flex items-center gap-4 border-t border-ink/10 pt-4 lg:mt-0 lg:w-[300px] lg:shrink-0 lg:self-stretch lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <time
              dateTime={notice.back.date}
              className="border bg-paper flex w-[72px] shrink-0 flex-col overflow-hidden rounded-lg border-ink/15 text-center shadow-[0_1px_0_rgba(0,0,0,0.04)]"
            >
              <span className="bg-clay py-1 text-[10px] font-semibold tracking-[0.14em] text-paper uppercase">
                {notice.back.month.slice(0, 3)}
              </span>
              <span className="font-display tabular-nums pt-1.5 text-[2rem] leading-none text-ink">
                {notice.back.day}
              </span>
              <span className="pt-1 pb-2 text-[11px] text-mid">{notice.back.weekday}</span>
            </time>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-mid">Voltamos</p>
              <p className="mt-0.5 text-[15px] leading-snug text-ink">
                {notice.back.day} de {notice.back.month}
              </p>
              {/* Um turno por linha: numa linha só, "17h" quebrava sozinho. */}
              <p className="tabular-nums mt-0.5 text-[13px] leading-snug text-mid">
                {notice.back.ranges.map(r => (
                  <span key={r} className="block whitespace-nowrap">
                    {r}
                  </span>
                ))}
              </p>
            </div>
          </div>
        )}

        {notice.days.length > 0 && (
          <div className="mt-5 border-t border-ink/10 pt-4 lg:mt-1 lg:w-[300px] lg:shrink-0 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <h3 className="font-sans text-[13px] font-medium text-mid">Dias com horário diferente</h3>
            <dl className="mt-2 flex flex-col gap-1.5 text-[14px]">
              {notice.days.map(d => (
                <div key={d.date} className="flex items-baseline justify-between gap-4">
                  <dt className="text-ink">
                    <time dateTime={d.date}>{d.label}</time>
                  </dt>
                  <dd className={`tabular-nums text-right ${d.closed ? 'text-mid' : 'text-ink'}`}>{d.hours}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[13px] text-mid">Nos outros dias, o horário de sempre.</p>
          </div>
        )}
      </div>
    </section>
  );
}
