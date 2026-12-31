'use client';

import { useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useFlash } from '@/lib/hooks/useFlash';
import { callApi } from '@/lib/platform/callApi';
import { daysToPost } from '@/lib/returns/returnSteps';
import { TIME_ZONE } from '@/lib/utils/format';

export interface ReverseLogisticsView {
  codigoObjeto: string;
  validade: string;
  postadoEm?: string;
  entregueEm?: string;
}

const formatDay = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00-03:00`).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    timeZone: TIME_ZONE,
  });

/**
 * Código de devolução dos Correios numa troca aprovada: o cliente leva o
 * pacote a qualquer agência com o código, sem pagar. Os Correios mandam o
 * código por e-mail; aqui dá para copiar e mandar pelo WhatsApp também.
 */
export function ReverseLogisticsCard({
  returnId,
  reversa,
  saving = false,
}: {
  returnId: string;
  reversa?: ReverseLogisticsView;
  /** A aprovação ainda está sendo gravada: a tela já mostra "Aprovada", mas o servidor ainda não sabe. */
  saving?: boolean;
}) {
  const [busy, setBusy] = useState<'' | 'gerar' | 'cancelar'>('');
  const [error, setError] = useState('');
  const [copied, flashCopied] = useFlash(2500);
  const url = `/api/painel/trocas/${returnId}/reversa`;

  async function call(method: 'POST' | 'DELETE') {
    const { res, data } = await callApi(url, { method });
    if (!res.ok) throw new Error(data.error ?? 'Não foi possível falar com os Correios.');
  }

  async function generate() {
    setBusy('gerar');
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
      message: 'Cancelar o código de devolução?',
      detail: 'O cliente não vai mais conseguir postar com ele. Você pode gerar outro depois.',
      confirmLabel: 'Cancelar código',
      cancelLabel: 'Manter o código',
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

  async function copy() {
    if (!reversa) return;
    const message = `Seu código de devolução dos Correios é ${reversa.codigoObjeto}. Leve o pacote a qualquer agência até ${formatDay(reversa.validade)} e informe esse código: o envio é por nossa conta.`;
    try {
      await navigator.clipboard.writeText(message);
      flashCopied();
    } catch {
      /* sem permissão */
    }
  }

  if (!reversa) {
    return (
      <div className="mt-3 flex flex-col gap-2">
        <button
          type="button"
          onClick={generate}
          disabled={!!busy || saving}
          className="border min-h-12 self-start rounded-full border-ink px-5 py-2 text-[15px] font-semibold text-ink transition-colors hover:bg-ink hover:text-paper disabled:opacity-50"
        >
          {busy === 'gerar' ? 'Falando com os Correios…' : 'Gerar código de devolução (Correios)'}
        </button>
        <p className="text-[15px] leading-snug text-mid sm:text-[13px]">
          O cliente posta de graça em qualquer agência; o frete sai do contrato da loja.
        </p>
        {error && (
          <p
            role="alert"
            className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
          >
            {error}
          </p>
        )}
      </div>
    );
  }

  const sent = !!(reversa.postadoEm || reversa.entregueEm);
  const expired = !sent && daysToPost(reversa.validade) < 0;

  return (
    <div className="border border-mist mt-3 flex flex-col gap-2 rounded-xl bg-warm/40 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-ink sm:text-[14px]">Código de devolução dos Correios</p>
          <p className="font-mono text-[15px] font-bold tracking-wide text-ink">{reversa.codigoObjeto}</p>
          <p className="text-[15px] text-mid sm:text-[12px]">
            {expired
              ? `Este código venceu em ${formatDay(reversa.validade)} e o cliente não consegue mais postar. Cancele e gere outro.`
              : reversa.entregueEm
                ? `O pacote chegou na loja em ${formatDay(reversa.entregueEm)}.`
                : reversa.postadoEm
                  ? `O cliente postou em ${formatDay(reversa.postadoEm)}. O pacote está a caminho.`
                  : `O cliente posta em qualquer agência até ${formatDay(reversa.validade)}. Os Correios mandaram o código por e-mail para ele.`}
          </p>
        </div>
        {!sent && (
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
      {!sent && !expired && (
        <button
          type="button"
          onClick={copy}
          className="self-start text-[15px] font-semibold text-clay hover:text-clay-d sm:text-[12px]"
        >
          {copied ? 'Mensagem copiada, é só colar no WhatsApp' : 'Copiar mensagem para o cliente'}
        </button>
      )}
      {error && (
        <p
          role="alert"
          className="border rounded-xl border-red-200 bg-red-50 px-3 py-2 text-[15px] text-red-600 sm:text-[12px]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
