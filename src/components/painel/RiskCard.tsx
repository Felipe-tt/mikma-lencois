'use client';
import { useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { OrderRisk, RiskAssessment } from '@/lib/payments/fraudSignals';
import { callApi } from '@/lib/platform/callApi';
import { TIME_ZONE } from '@/lib/utils/format';
import type { Order } from '@/types';

/**
 * Detector de golpe no painel do pedido. Mostra a avaliação gravada no
 * pagamento (ou calculada na hora, para pedido antigo) e, se o envio estiver
 * segurado, o botão para liberar depois de conferir.
 */
export function RiskCard({ order, user }: { order: Order; user: { getIdToken: () => Promise<string> } | null }) {
  // A avaliação fica numa coleção só da equipe (o cliente lê o pedido): vem
  // pela API, e é buscada de novo quando o envio é segurado ou liberado.
  const hold = !!order.risk?.hold;
  const [risk, setRisk] = useState<(RiskAssessment & Partial<OrderRisk>) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    callApi<{ risk: RiskAssessment & Partial<OrderRisk> }>(`/api/painel/pedidos/${order.id}/fraud-signals`)
      .then(({ res, data }) => {
        if (!cancelled) setRisk(res.ok ? (data.risk ?? null) : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hold, order.id, user]);

  if (!risk || (risk.level === 'baixo' && risk.signals.length === 0 && !risk.releasedBy)) return null;

  async function release() {
    const { confirmed } = await confirmDialog({
      message: 'Liberar o envio deste pedido?',
      detail:
        'Confirme só depois de conferir os sinais (fale com o cliente se precisar). Fica registrado quem liberou.',
      confirmLabel: 'Conferi, liberar envio',
    });
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const { res, data } = await callApi<{ risk: RiskAssessment & Partial<OrderRisk> }>(
        `/api/painel/pedidos/${order.id}/fraud-signals`,
        {
          method: 'POST',
          body: { action: 'release' },
        },
      );
      if (!res.ok) setError(data.error ?? 'Não foi possível liberar.');
      else if (data.risk) setRisk(data.risk);
    } catch {
      setError('Erro de conexão. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  const tone = risk.hold
    ? 'border-2 border-red-400 bg-red-50'
    : risk.level === 'alto' || risk.level === 'atencao'
      ? 'border border-amber-300 bg-amber-50'
      : 'border border-mist bg-warm';
  // Sem número: "risco 35" não dizia nada a quem embala o pedido. Título em
  // palavras e, com um motivo só, uma frase; com vários, a lista.
  const title = risk.hold
    ? 'Pedido suspeito: o envio está parado'
    : risk.releasedBy
      ? 'Pedido conferido'
      : risk.level === 'baixo'
        ? 'Pedido parece seguro'
        : 'Confira antes de enviar';
  const reasons = risk.signals.map(s => s.reason);

  return (
    <div role={risk.hold ? 'alert' : undefined} className={`${tone} rounded-xl px-5 py-4`}>
      <p className="mb-1 text-[15px] font-bold text-ink">{title}</p>
      {reasons.length === 1 ? (
        <p className="text-[15px] text-ink/80 sm:text-[14px]">
          {risk.level === 'baixo' && !risk.hold && !risk.releasedBy ? 'Só um detalhe: ' : 'Motivo: '}
          {/^\p{Lu}\p{Ll}/u.test(reasons[0]) ? reasons[0].charAt(0).toLowerCase() + reasons[0].slice(1) : reasons[0]}.
        </p>
      ) : (
        reasons.length > 1 && (
          <>
            <p className="text-[15px] text-ink/80 sm:text-[14px]">Motivos:</p>
            <ul className="list-disc space-y-0.5 pl-5 text-[15px] text-ink/80 sm:text-[14px]">
              {reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </>
        )
      )}
      {risk.releasedBy && (
        <p className="mt-1.5 text-[15px] text-mid sm:text-[13px]">
          Liberado por {risk.releasedBy}
          {risk.releasedAt ? ` em ${new Date(risk.releasedAt).toLocaleString('pt-BR', { timeZone: TIME_ZONE })}` : ''}.
        </p>
      )}
      {risk.hold ? (
        <>
          <p className="mt-2 text-[15px] text-ink/80 sm:text-[14px]">
            O despacho e a nota automática esperam a sua conferência. Na dúvida, fale com o cliente antes.
          </p>
          <button
            disabled={busy}
            onClick={release}
            className="mt-2.5 min-h-12 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper disabled:opacity-50"
          >
            {busy ? 'Liberando…' : 'Conferi, liberar envio'}
          </button>
        </>
      ) : (
        !risk.releasedBy && (
          <p className="mt-1.5 text-[15px] text-mid sm:text-[13px]">
            Não é confirmação de fraude, só um cruzamento de dados. Use seu julgamento.
          </p>
        )
      )}
      {error && (
        <p role="alert" className="mt-2 text-[15px] text-red-700 sm:text-[14px]">
          {error}
        </p>
      )}
    </div>
  );
}
