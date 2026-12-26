'use client';

import { doc, onSnapshot } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { db } from '@/lib/firebase/db';
import { COSTS_COLLECTION, COSTS_DOC } from '@/lib/orders/constants';
import { callApi } from '@/lib/platform/callApi';
import { pickupWithCosts } from '@/lib/returns/returnCosts';
import type { ReturnCosts } from '@/lib/returns/types';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

export interface UberPickupView {
  deliveryId: string;
  trackingUrl?: string;
  status?: string;
  feeCents?: number;
  coletadoEm?: string;
  entregueEm?: string;
}

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  });

const STATUS: Record<string, string> = {
  pending: 'Procurando entregador',
  pickup: 'Entregador indo buscar na casa do cliente',
  pickup_complete: 'Entregador com o pacote, vindo para a loja',
  dropoff: 'Entregador com o pacote, vindo para a loja',
  delivered: 'Pacote entregue na loja',
};

const errorBox = 'text-[15px] sm:text-[12px] text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-xl';
const buttonClass =
  'self-start min-h-12 border border-ink text-ink text-[15px] font-semibold px-5 py-2 hover:bg-ink hover:text-paper transition-colors disabled:opacity-50 rounded-full';

/**
 * Troca de pedido que chegou pela Uber: a loja chama um entregador para
 * buscar as peças na casa do cliente e trazer para a loja.
 */
export function UberPickupCard({
  returnId,
  coleta: returnPickup,
  saving = false,
}: {
  returnId: string;
  coleta?: UberPickupView;
  saving?: boolean;
}) {
  // Valor da corrida: nos custos internos da troca (só a equipe lê); troca
  // antiga ainda tem em coletaUber.
  const [costs, setCosts] = useState<ReturnCosts | null>(null);
  const deliveryId = returnPickup?.deliveryId;
  useEffect(() => {
    if (!deliveryId) return;
    return onSnapshot(
      doc(db, 'returns', returnId, COSTS_COLLECTION, COSTS_DOC),
      snap => setCosts((snap.data() as ReturnCosts | undefined) ?? null),
      err => console.error('[painel/trocas] custos da coleta:', err),
    );
  }, [returnId, deliveryId]);
  const pickup = pickupWithCosts(returnPickup, costs);
  const [busy, setBusy] = useState<'' | 'chamar' | 'cancelar'>('');
  const [error, setError] = useState('');
  const url = `/api/painel/trocas/${returnId}/coleta-uber`;

  async function call(method: 'POST' | 'DELETE') {
    const { res, data } = await callApi(url, { method });
    if (!res.ok) throw new Error(data.error ?? 'Não foi possível falar com a Uber.');
  }

  async function request() {
    const { confirmed } = await confirmDialog({
      message: 'Chamar o entregador agora?',
      detail:
        'Ele sai para a casa do cliente em poucos minutos. Confirme antes que o cliente está em casa com o pacote pronto.',
      confirmLabel: 'Chamar entregador',
    });
    if (!confirmed) return;
    setBusy('chamar');
    setError('');
    try {
      await call('POST');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sem conexão.');
    } finally {
      setBusy('');
    }
  }

  async function cancel() {
    const { confirmed } = await confirmDialog({
      message: 'Cancelar a coleta?',
      detail: 'O entregador deixa de ir até o cliente. Você pode chamar outro depois.',
      confirmLabel: 'Cancelar coleta',
      cancelLabel: 'Manter a coleta',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy('cancelar');
    setError('');
    try {
      await call('DELETE');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sem conexão.');
    } finally {
      setBusy('');
    }
  }

  if (!pickup) {
    return (
      <div className="mt-3 flex flex-col gap-2">
        <button type="button" onClick={request} disabled={!!busy || saving} className={buttonClass}>
          {busy === 'chamar' ? 'Chamando a Uber…' : 'Chamar entregador da Uber'}
        </button>
        <p className="text-[15px] leading-snug text-mid sm:text-[13px]">
          Combine o horário com o cliente antes: o entregador sai na hora e leva o pacote até a loja. A corrida é por
          conta da loja.
        </p>
        {error && (
          <p role="alert" className={errorBox}>
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="border border-mist mt-3 flex flex-col gap-2 rounded-xl bg-warm/40 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-ink sm:text-[14px]">Coleta pela Uber</p>
          <p className="text-[15px] font-semibold text-ink sm:text-[14px]">
            {pickup.entregueEm ? STATUS.delivered : (STATUS[pickup.status ?? 'pending'] ?? 'Em andamento')}
          </p>
          <p className="text-[15px] text-mid sm:text-[12px]">
            {pickup.entregueEm
              ? `Chegou em ${formatTime(pickup.entregueEm)}. Confira as peças e conclua.`
              : pickup.coletadoEm
                ? `Pegou o pacote em ${formatTime(pickup.coletadoEm)}.`
                : 'O cliente recebeu um e-mail avisando que o entregador está indo.'}
            {typeof pickup.feeCents === 'number' &&
              pickup.feeCents > 0 &&
              ` Corrida: ${formatCurrency(pickup.feeCents)}.`}
          </p>
        </div>
        {!pickup.coletadoEm && !pickup.entregueEm && (
          <button
            type="button"
            onClick={cancel}
            disabled={!!busy}
            className="shrink-0 text-[15px] text-mid underline underline-offset-2 hover:text-red-600 disabled:opacity-50 sm:text-[12px]"
          >
            {busy === 'cancelar' ? 'Cancelando…' : 'Cancelar'}
          </button>
        )}
      </div>
      {pickup.trackingUrl && !pickup.entregueEm && (
        <a
          href={pickup.trackingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start text-[15px] font-semibold text-clay hover:text-clay-d sm:text-[12px]"
        >
          Acompanhar o entregador
        </a>
      )}
      {error && (
        <p role="alert" className={errorBox}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Troca entregue no balcão: a equipe marca quando recebe as peças. */
export function StoreCard({
  recebidaEm,
  onReceber,
  busy = false,
}: {
  recebidaEm?: string;
  onReceber: () => void;
  busy?: boolean;
}) {
  if (recebidaEm) {
    return (
      <div className="border border-mist mt-3 rounded-xl bg-warm/40 px-4 py-3">
        <p className="text-[15px] font-bold text-ink sm:text-[14px]">Entrega na loja</p>
        <p className="text-[15px] text-ink sm:text-[13px]">
          Peças recebidas em {formatTime(recebidaEm)}. Confira e conclua.
        </p>
      </div>
    );
  }
  return (
    <div className="mt-3 flex flex-col gap-2">
      <button type="button" onClick={onReceber} disabled={busy} className={buttonClass}>
        Recebi as peças na loja
      </button>
      <p className="text-[15px] leading-snug text-mid sm:text-[13px]">
        O cliente vai trazer as peças no balcão. Quando chegarem, toque aqui: ele recebe um e-mail.
      </p>
    </div>
  );
}
