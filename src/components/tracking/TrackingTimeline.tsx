'use client';

import { useEffect, useState, useCallback } from 'react';

import type { TrackingResult } from '@/app/api/tracking/[code]/route';
import {
  IconAlert,
  IconArrowRight,
  IconCheck,
  IconClock,
  IconPin,
  IconTruck,
  IconPackage,
  IconDot,
} from '@/components/ui/Icon';
import { auth } from '@/lib/firebase/client';
import { userMessage } from '@/lib/platform/userMessage';
import { TIME_ZONE } from '@/lib/utils/format';

interface Props {
  // Passa trackingCode para Correios (via Link&Track)
  // Passa orderId para os demais (usa o código salvo no pedido, ex.: Jadlog)
  trackingCode?: string;
  orderId?: string;
  carrierName?: string;
  /** Já entregue: sem resposta da transportadora não é erro, não há o que esperar. */
  entregue?: boolean;
  /** Nossa previsão ("quinta-feira, 07/01"), para quando a transportadora não traz a dela. */
  previsao?: string;
}

// SVG inline, sem emojis
function StatusIcon({ status, active }: { status: string; active: boolean }) {
  const s = status.toLowerCase();
  const cls = `w-4 h-4 ${active ? 'stroke-white' : 'stroke-faint'}`;
  const base = {
    fill: 'none' as const,
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  if (s.includes('entregue') || s.includes('entrega efetuada')) {
    return <IconCheck className={cls} {...base} />;
  }
  if (s.includes('saiu para entrega') || s.includes('em rota')) {
    return <IconTruck className={cls} {...base} />;
  }
  if (s.includes('postado') || s.includes('coletado')) {
    return <IconPackage className={cls} {...base} />;
  }
  if (s.includes('triagem') || s.includes('encaminhado') || s.includes('transferência')) {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <polyline points="23 4 23 10 17 10" />
        <polyline points="1 20 1 14 7 14" />
        <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
      </svg>
    );
  }
  if (s.includes('chegou') || s.includes('recebido')) {
    return <IconPin className={cls} {...base} />;
  }
  if (s.includes('aguardando') || s.includes('etiqueta')) {
    return <IconClock className={cls} {...base} />;
  }
  if (s.includes('tentativa') || s.includes('não entregue') || s.includes('ausente')) {
    return <IconAlert className={cls} {...base} />;
  }
  if (s.includes('devolvido') || s.includes('devolução') || s.includes('cancelado')) {
    return (
      <svg viewBox="0 0 24 24" className={cls} {...base}>
        <polyline points="9 14 4 9 9 4" />
        <path d="M20 20v-7a4 4 0 00-4-4H4" />
      </svg>
    );
  }
  // default dot
  return <IconDot fill={active ? 'white' : '#B09C8C'} className={cls} />;
}

function statusColor(status: string, isFirst: boolean): string {
  if (!isFirst) return 'bg-mist';
  const s = status.toLowerCase();
  if (s.includes('entregue') || s.includes('entrega efetuada')) return 'bg-emerald-500';
  if (
    s.includes('tentativa') ||
    s.includes('não entregue') ||
    s.includes('ausente') ||
    s.includes('devolvido') ||
    s.includes('cancelado')
  ) {
    return 'bg-amber-400';
  }
  return 'bg-clay';
}

function Previsao({ texto }: { texto?: string }) {
  if (!texto) return null;
  return (
    <p className="text-[15px] text-ink">
      <span className="font-semibold">Previsão de entrega:</span> até {texto}
    </p>
  );
}

export function TrackingTimeline({ trackingCode, orderId, carrierName, entregue, previsao }: Props) {
  const [result, setResult] = useState<TrackingResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const key = orderId ?? trackingCode;

  const fetch_ = useCallback(async () => {
    if (!key) return;
    setLoading(true);
    setError('');
    try {
      // Busca por orderId agora exige autenticação (corrige IDOR: antes,
      // qualquer pessoa com o orderId via URL conseguia ver o rastreio de
      // pedidos de outras contas). Busca por trackingCode dos Correios
      // continua pública, sem exigir token.
      const headers: HeadersInit = {};
      if (orderId) {
        const idToken = await auth.currentUser?.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const res = await fetch(`/api/tracking/${encodeURIComponent(key)}`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Erro ao buscar rastreio');
      setResult(data);
    } catch (err) {
      setError(userMessage(err, 'Não foi possível buscar o rastreio'));
    } finally {
      setLoading(false);
    }
  }, [key, orderId]);

  // Busca os dados ao abrir (e quando o filtro muda): carregar do servidor é o uso certo de um effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- busca o rastreio no servidor
    fetch_();
  }, [fetch_]);

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-4">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-clay-l/30 border-t-clay-l" />
        <span className="text-[15px] text-faint">Buscando atualizações{carrierName ? ` da ${carrierName}` : ''}…</span>
      </div>
    );
  }

  if (entregue && (error || !result?.events.length) && !result?.trackingUrl) {
    return (
      <p className="text-[13.5px] leading-relaxed text-mid">
        O pedido já foi entregue. O caminho dele na transportadora não está disponível.
      </p>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col gap-2 py-3">
        <Previsao texto={previsao} />
        <p className="text-[15px] leading-relaxed text-mid">{error}</p>
        <button
          type="button"
          onClick={fetch_}
          className="-ml-4 min-h-12 self-start rounded-full px-4 text-[15px] font-semibold text-clay transition-colors hover:bg-clay/5 hover:text-clay-d"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  // Se não tem eventos mas tem URL externa (ex: Jadlog), mostra link direto
  if (!result || result.events.length === 0) {
    if (result?.trackingUrl) {
      return (
        <div className="flex flex-col gap-3 py-3">
          <p className="text-[15px] leading-relaxed text-mid">
            Rastreie diretamente no site da transportadora para ver os eventos detalhados.
          </p>
          <a
            href={result.trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-12 items-center gap-2 self-start text-[15px] font-semibold text-clay transition-colors hover:text-clay-d"
          >
            Rastrear{carrierName ? ` na ${carrierName}` : ''}
            <IconArrowRight size={12} strokeWidth={2.5} />
          </a>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-2 py-3">
        <Previsao texto={previsao} />
        <p className="text-[15px] leading-relaxed text-faint">
          Ainda sem movimentações registradas. Pode levar até 24h após a postagem.
        </p>
      </div>
    );
  }

  return (
    <div>
      {!result.expectedDate && !entregue && previsao && (
        <div className="mb-3">
          <Previsao texto={previsao} />
        </div>
      )}
      {result.expectedDate && (
        <p className="mb-3 text-[15px] text-ink">
          <span className="font-semibold">Previsão de entrega:</span>{' '}
          {new Date(result.expectedDate).toLocaleDateString('pt-BR', {
            weekday: 'long',
            day: '2-digit',
            month: '2-digit',
            timeZone: TIME_ZONE,
          })}
        </p>
      )}
      <div className="mb-2 flex items-center justify-between gap-3">
        {result.service && <p className="text-[13px] text-faint">{result.service}</p>}
        <div className="ml-auto flex items-center gap-4">
          {result.trackingUrl && (
            <a
              href={result.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center gap-1 text-[14px] font-semibold text-mid transition-colors hover:text-ink"
            >
              Ver no site
              <IconArrowRight size={12} strokeWidth={2.5} />
            </a>
          )}
          <button
            type="button"
            onClick={fetch_}
            className="min-h-12 text-[14px] font-semibold text-clay transition-colors hover:text-clay-d"
          >
            Atualizar
          </button>
        </div>
      </div>

      <div className="relative">
        <div className="absolute top-5 bottom-5 left-[18px] w-px bg-mist" />
        <div className="flex flex-col gap-5">
          {result.events.map((ev, i) => (
            <div key={i} className="flex items-start gap-4">
              <div
                className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${statusColor(ev.status, i === 0)}`}
              >
                <StatusIcon status={ev.status} active={i === 0} />
              </div>
              <div className="flex-1 pt-1.5">
                <p className={`text-[15px] leading-snug font-semibold ${i === 0 ? 'text-ink' : 'text-mid'}`}>
                  {ev.status}
                </p>
                {ev.subStatus && ev.subStatus.length > 0 && (
                  <p className="mt-0.5 text-[14px] leading-relaxed text-faint">{ev.subStatus.join(' · ')}</p>
                )}
                {(ev.location || ev.date) && (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {ev.location && <span className="text-[13px] text-faint">{ev.location}</span>}
                    {ev.location && ev.date && <span className="text-mist">·</span>}
                    {ev.date && (
                      <span className="tabular-nums text-[13px] text-faint">
                        {ev.date}
                        {ev.time ? ` às ${ev.time}` : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {result.source === 'cache' && (
        <p className="mt-4 text-right text-[12px] text-faint">
          Atualizado às{' '}
          {new Date(result.updatedAt).toLocaleTimeString('pt-BR', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: TIME_ZONE,
          })}
        </p>
      )}
    </div>
  );
}
