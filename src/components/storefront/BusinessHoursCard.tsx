'use client';

import { parseBusinessHours, getOpenStatus, groupConsecutiveDays } from '@/lib/content/businessHours';
import { useNow } from '@/lib/hooks/useClientOnly';
import { TIME_ZONE } from '@/lib/utils/format';

interface Props {
  businessHours: string;
  timezone?: string;
  holidayHours?: string;
}

/**
 * Versão client-side do card de horário de funcionamento.
 * A página Sobre usa ISR (revalidate: 86400) então o status "aberto agora"
 * calculado no servidor ficaria desatualizado por até 24h. Este componente
 * recalcula no navegador a cada minuto para sempre refletir o horário real.
 */
export function BusinessHoursCard({ businessHours, timezone = TIME_ZONE, holidayHours }: Props) {
  // Começa em null (não Date.now()) de propósito: este componente é
  // renderizado no servidor também (SSR), e se calculássemos o status
  // "aberto/fechado" ali com Date.now(), o servidor e o primeiro render
  // do cliente podem cair em instantes diferentes — bem na virada do
  // horário (ex.: servidor às 17:59:59, cliente às 18:00:01), um mostra
  // "Aberto" e o outro "Fechado", e o React acusa erro de hidratação
  // (e a badge pisca errado na tela por um instante).
  // Com null, servidor e o primeiro render do cliente mostram o mesmo
  // placeholder neutro; só depois de montar (useNow, só no
  // cliente) é que calculamos o horário de verdade.
  const now = useNow();

  const hours = parseBusinessHours(businessHours);
  // "Aberto agora" respeita o fim de ano; a tabela segue sendo a da semana.
  const status = now !== null ? getOpenStatus(parseBusinessHours(businessHours, holidayHours), timezone) : null;
  const groups = groupConsecutiveDays(hours);

  return (
    <div className="border border-mist rounded-2xl px-6 py-5" data-now={now ?? undefined}>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[10.5px] font-bold tracking-[0.18em] text-faint uppercase">Horário de funcionamento</p>
        {status && (
          <span
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide uppercase ${
              status.isOpen ? 'bg-green-100 text-green-700' : 'bg-warm text-faint'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status.isOpen ? 'bg-green-500' : 'bg-faint'}`} />
            {status.isOpen ? 'Aberto' : 'Fechado'}
          </span>
        )}
      </div>
      <p className="mb-4 text-[12px] text-mid">{status?.nextChangeLabel ?? '\u00A0'}</p>
      <dl className="flex flex-col gap-2.5">
        {groups.map(g => (
          <div key={g.label} className="flex items-start justify-between gap-4 text-[13px]">
            <dt className="shrink-0 pt-px text-faint">{g.label}</dt>
            <dd
              className={`tabular-nums flex flex-col items-end gap-0.5 text-right ${g.text === 'Fechado' ? 'text-faint' : 'text-ink'}`}
            >
              {g.ranges.map((r, idx) => (
                <span key={idx}>{r}</span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
