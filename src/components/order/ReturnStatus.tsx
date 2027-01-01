'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

import { REPLACEMENT_EXPIRED, useReplacementOrder } from '@/lib/hooks/useReplacementOrder';
import type { ReturnMethod } from '@/lib/returns/returnRequest';
import { isClosedReturn } from '@/lib/returns/returnStatus';
import { formatCurrency, formatDayMonth } from '@/lib/utils/format';
import type { ReturnRequest } from '@/types';

import { returnMoneyText, type ReturnMoney } from './returnMoney';

// Situação da troca ou devolução já pedida, no cartão do pedido.

export type ReturnWithDetails = ReturnRequest & {
  defeito?: boolean;
  devolverPor?: ReturnMethod;
  reversa?: { codigoObjeto: string; validade: string; entregueEm?: string };
  coletaUber?: { coletadoEm?: string; entregueEm?: string };
  recebidaEm?: string;
  saldoCents?: number;
  reenvioOrderId?: string;
  motivoRecusa?: string;
  estorno?: ReturnMoney['estorno'];
};

/** Frase da situação atual, do pedido recebido até a conclusão ou recusa. */
function statusText(
  current: ReturnWithDetails,
  r: ReturnWithDetails['reversa'],
  currentMethod: ReturnMethod,
  arrived: boolean,
): string {
  if (current.status === 'solicitada') return 'Recebemos seu pedido. A loja responde em até 1 dia útil.';
  if (current.status === 'aprovada') {
    if (arrived) return 'As peças chegaram na loja. Estamos conferindo e já te avisamos.';
    if (currentMethod === 'uber') {
      if (!current.coletaUber) {
        return 'Aprovado! A loja vai combinar o horário com você e mandar um entregador da Uber buscar as peças, sem custo.';
      }
      return current.coletaUber.coletadoEm
        ? 'O entregador já pegou o pacote e está levando para a loja.'
        : 'Um entregador da Uber está indo buscar as peças. Deixe o pacote pronto.';
    }
    if (currentMethod === 'loja') return 'Aprovado! Leve as peças na loja quando puder, no horário de funcionamento.';
    return r
      ? `Leve o pacote a qualquer agência dos Correios até ${formatDayMonth(r.validade)} e informe o código abaixo. O envio é por nossa conta.`
      : 'Aprovado! A loja vai gerar o código para você enviar pelos Correios sem custo.';
  }
  if (current.status === 'concluida') return 'Concluído. Obrigado pela paciência.';
  if (isClosedReturn(current)) return `Encerrado sem as peças voltarem. Motivo: ${current.motivoRecusa}`;
  return current.motivoRecusa
    ? `Não foi aprovado. Motivo: ${current.motivoRecusa}`
    : 'Não foi aprovado. Se tiver dúvida, fale com a loja.';
}

function kindLabel(current: ReturnWithDetails): string {
  if (current.defeito) return 'Troca por defeito';
  return current.type === 'troca' ? 'Troca' : 'Devolução';
}

export function ReturnStatus({
  current,
  orderId,
  withinWindow,
  hasRemaining,
  onReopen,
  card,
  justSent,
}: {
  current: ReturnWithDetails;
  orderId: string;
  withinWindow: boolean;
  hasRemaining: boolean;
  onReopen: () => void;
  /** Compra no cartão: o estorno pode cair só na fatura seguinte. */
  card: boolean;
  /** Acabou de enviar: o foco vem para cá (o formulário sumiu da tela). */
  justSent?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (justSent) ref.current?.focus();
  }, [justSent]);
  const replacement = useReplacementOrder(current.reenvioOrderId);
  const balance = current.saldoCents ?? 0;
  const r = current.reversa;
  const currentMethod = current.devolverPor ?? 'correios';
  // Recusada ou encerrada: não há peça nova para pagar.
  const open = current.status !== 'recusada';
  const arrived = !!(r?.entregueEm || current.coletaUber?.entregueEm || current.recebidaEm);
  const text = statusText(current, r, currentMethod, arrived);
  const money = returnMoneyText(current, { card, arrived });
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="border border-mist rounded-2xl p-5 outline-none"
      aria-label="Troca ou devolução"
    >
      <p className="text-[13px] font-semibold text-ink">{kindLabel(current)}</p>
      <p className="mt-1 text-[14px] leading-relaxed text-ink">{text}</p>
      {money && <p className="mt-2 text-[13px] leading-relaxed text-mid">{money}</p>}
      {current.status === 'aprovada' && r && !r.entregueEm && (
        <p className="mt-3 rounded-xl bg-warm px-3 py-2.5">
          <span className="block text-[11px] text-faint">Código de postagem dos Correios</span>
          <span className="font-mono text-[16px] font-bold tracking-wide text-ink">{r.codigoObjeto}</span>
        </p>
      )}
      {open && balance > 0 && replacement?.state === 'venceu' && (
        <p className="mt-3 rounded-xl bg-warm px-3 py-2.5 text-[13px] leading-relaxed text-ink">
          {REPLACEMENT_EXPIRED}
        </p>
      )}
      {open && balance > 0 && replacement?.state === 'aguardando' && (
        <Link
          href={`/pedidos/${replacement.orderId}`}
          className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-warm px-3 py-2.5 text-[13px] text-ink hover:bg-warm/70"
        >
          <span>
            Pague {formatCurrency(balance)} (diferença e frete)
            {replacement.payBy ? ` até ${formatDayMonth(replacement.payBy)}` : ''} para receber a peça nova
          </span>
          <span className="shrink-0 font-semibold text-clay">Pagar</span>
        </Link>
      )}
      <Link
        href={`/pedidos/${orderId}/troca`}
        className="border mt-4 inline-flex h-11 items-center gap-1.5 rounded-full border-ink px-4 text-[13px] font-semibold text-ink transition-[background-color,color,scale] duration-150 hover:bg-ink hover:text-paper active:scale-[0.98]"
      >
        {current.status === 'aprovada' && r && !r.entregueEm ? 'Ver código e como enviar' : 'Acompanhar troca'}
      </Link>
      {current.status === 'recusada' && withinWindow && (
        <button
          type="button"
          onClick={onReopen}
          className="mt-2 flex min-h-11 items-center text-[13px] font-semibold text-clay underline underline-offset-2 hover:text-clay-d"
        >
          Fazer uma nova solicitação
        </button>
      )}
      {/* Concluída e ainda no prazo: outra peça do pedido pode ter problema
          (antes só pelo WhatsApp). Só as peças que ainda não voltaram. */}
      {current.status === 'concluida' && withinWindow && hasRemaining && (
        <button
          type="button"
          onClick={onReopen}
          className="mt-2 flex min-h-11 items-center text-[13px] font-semibold text-clay underline underline-offset-2 hover:text-clay-d"
        >
          Pedir troca de outra peça
        </button>
      )}
    </section>
  );
}
