'use client';
import Link from 'next/link';
import { useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { IconReceipt } from '@/components/ui/Icon';
import type { NfeEnvironment } from '@/lib/nfe/config';
import { nfeDocUrl } from '@/lib/nfe/links';
import type { NfeRecord, NfeStatus } from '@/lib/nfe/types';
import { callApi } from '@/lib/platform/callApi';
import type { Order } from '@/types';

const STATUS_LABEL: Record<NfeStatus, string> = {
  processando: 'Enviando à SEFAZ',
  autorizada: 'Autorizada',
  erro: 'Rejeitada',
  denegada: 'Denegada',
  cancelada: 'Cancelada',
  inutilizada: 'Número inutilizado',
  pendente_dados: 'Faltam dados',
};
const STATUS_TONE: Record<NfeStatus, string> = {
  processando: 'bg-amber-50 text-amber-700 border-amber-200',
  autorizada: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  erro: 'bg-red-50 text-red-700 border-red-200',
  denegada: 'bg-red-50 text-red-700 border-red-200',
  cancelada: 'bg-warm text-mid border-mist',
  inutilizada: 'bg-warm text-mid border-mist',
  pendente_dados: 'bg-red-50 text-red-700 border-red-200',
};
const PAID = new Set(['paid', 'preparing', 'shipped', 'delivered']);
type Action = 'emit' | 'sync' | 'cancel' | 'inutilizar';

function NfeBlock({
  env,
  rec,
  order,
  busy,
  busyAction,
  onAction,
}: {
  env: NfeEnvironment;
  rec?: NfeRecord;
  order: Order;
  busy: boolean;
  /** Qual botão foi tocado: só ele troca o texto enquanto espera a SEFAZ. */
  busyAction: Action | null;
  onAction: (action: Action, env: NfeEnvironment) => void;
}) {
  const test = env === 'homologacao';
  const active = order.status !== 'cancelled';
  const canEmit =
    (test || PAID.has(order.status)) &&
    (!rec || rec.status === 'erro' || rec.status === 'pendente_dados' || (rec.status === 'cancelada' && active));
  const danfe = nfeDocUrl(order.id, rec, 'danfe');
  const xml = !rec?.xmlPendente ? nfeDocUrl(order.id, rec, 'xml') : null;
  const btn =
    'min-h-10 px-3.5 text-[15px] sm:text-[12px] font-semibold rounded-full border transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:opacity-50 inline-flex items-center';
  const doing = (a: Action) => busy && busyAction === a;
  const ghost = `${btn} border-mist text-ink hover:bg-warm`;
  return (
    <div className="border-b border-warm py-3 last:border-0">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-[15px] font-semibold text-ink sm:text-[12px]">
          {test ? 'Nota de teste (homologação, sem valor fiscal)' : 'Nota fiscal'}
        </p>
        {rec && (
          <span
            className={`border rounded-sm px-2 py-0.5 text-[15px] font-bold sm:text-[13px] ${STATUS_TONE[rec.status]}`}
          >
            {STATUS_LABEL[rec.status]}
          </span>
        )}
      </div>
      {rec?.numero && (
        <p className="mb-2 text-[15px] text-mid sm:text-[12px]">
          Nº {rec.numero} · série {rec.serie}
          {rec.chave && rec.status === 'autorizada' && (
            <span className="mt-0.5 block font-mono text-sm break-all text-faint sm:text-[12px]">{rec.chave}</span>
          )}
        </p>
      )}
      {rec?.mensagem && (
        <p
          className={`mb-2 text-[15px] break-words sm:text-[12px] ${rec.status === 'processando' ? 'text-amber-700' : 'text-red-700'}`}
        >
          {rec.mensagem}
        </p>
      )}
      {rec?.xmlPendente && (
        <p className="mb-2 text-[15px] text-faint sm:text-[12px]">
          Autorizada pela consulta à SEFAZ: o XML pode ser baixado no portal nacional da NF-e com a chave.
        </p>
      )}
      {!rec && !test && !PAID.has(order.status) && (
        <p className="mb-2 text-[15px] text-faint sm:text-[12px]">Sai depois do pagamento.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {canEmit && (
          <button
            disabled={busy}
            onClick={() => onAction('emit', env)}
            className={`${btn} ${test ? 'border-mist text-ink hover:bg-warm' : 'border-ink bg-ink text-paper hover:bg-ink/80'}`}
          >
            {doing('emit')
              ? 'Enviando…'
              : rec
                ? 'Emitir de novo'
                : test
                  ? 'Emitir nota de teste'
                  : 'Emitir nota fiscal'}
          </button>
        )}
        {rec?.status === 'processando' && (
          <button disabled={busy} onClick={() => onAction('sync', env)} className={ghost}>
            {doing('sync') ? 'Consultando…' : 'Consultar SEFAZ'}
          </button>
        )}
        {danfe && (
          <a href={danfe} target="_blank" rel="noopener noreferrer" className={ghost}>
            DANFE (PDF)
          </a>
        )}
        {xml && (
          <a href={xml} className={ghost}>
            XML
          </a>
        )}
        {rec?.status === 'autorizada' && (
          <button
            disabled={busy}
            onClick={() => onAction('cancel', env)}
            className={`${btn} border-red-200 text-red-700 hover:bg-red-50`}
          >
            {doing('cancel') ? 'Cancelando…' : 'Cancelar nota'}
          </button>
        )}
        {rec?.status === 'erro' && rec.numero && !rec.numeroUsado && !active && (
          <button disabled={busy} onClick={() => onAction('inutilizar', env)} className={ghost}>
            {doing('inutilizar') ? 'Inutilizando…' : 'Inutilizar número'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Nota fiscal do pedido no painel: produção e teste (homologação). */
export function NfeCard({ order, hasCertificate }: { order: Order; hasCertificate: boolean }) {
  const [busy, setBusy] = useState<NfeEnvironment | null>(null);
  const [busyAction, setBusyAction] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sem certificado não há nota: nem os botões aparecem.
  if (!hasCertificate && !order.nfe && !order.nfeTeste) {
    return (
      <div className="bg-paper border border-mist rounded-2xl px-5 py-4">
        <div className="mb-1 flex items-center gap-2.5">
          <IconReceipt size={16} className="shrink-0 text-clay" />
          <h2 className="font-sans text-[15px] font-semibold text-ink">Nota fiscal</h2>
        </div>
        <p className="text-[15px] text-faint sm:text-[12px]">
          Para emitir notas, importe o certificado digital em{' '}
          <Link href="/painel/configuracoes" className="font-semibold text-clay">
            Configurações
          </Link>
          .
        </p>
      </div>
    );
  }

  async function onAction(action: Action, environment: NfeEnvironment) {
    let justification: string | undefined;
    if (action === 'cancel') {
      const { confirmed, value } = await confirmDialog({
        message: 'Cancelar a nota fiscal?',
        detail: 'A SEFAZ só aceita até 24h depois da autorização. Escreva o motivo (mínimo 15 letras).',
        withInput: true,
        inputPlaceholder: 'Ex.: venda cancelada a pedido do cliente',
        confirmLabel: 'Cancelar nota',
        cancelLabel: 'Manter a nota',
        variant: 'danger',
      });
      if (!confirmed) return;
      justification = (value ?? '').trim();
      if (justification.length < 15) {
        setError('O motivo precisa ter pelo menos 15 letras.');
        return;
      }
    } else if (action === 'emit' && environment === 'producao') {
      const { confirmed } = await confirmDialog({
        message: 'Emitir a nota fiscal deste pedido?',
        detail: 'A nota vai para a SEFAZ com valor fiscal, no CPF e endereço do cliente.',
        confirmLabel: 'Emitir',
      });
      if (!confirmed) return;
    } else if (action === 'inutilizar') {
      const { confirmed } = await confirmDialog({
        message: 'Inutilizar este número de nota?',
        detail: 'Use quando o pedido não vai mais ter nota. Informa à SEFAZ que o número não será usado.',
        confirmLabel: 'Inutilizar',
        variant: 'danger',
      });
      if (!confirmed) return;
    }
    setBusy(environment);
    setBusyAction(action);
    setError(null);
    try {
      const { res, data } = await callApi(`/api/orders/${order.id}/nfe`, {
        method: 'POST',
        body: { action, environment, justificativa: justification },
      });
      if (!res.ok) setError(data.error ?? 'Não foi possível falar com a SEFAZ.');
    } catch {
      setError('Erro de conexão. Tente de novo.');
    } finally {
      setBusy(null);
      setBusyAction(null);
    }
  }

  return (
    <div className="bg-paper border border-mist overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2.5 px-5 pt-4">
        <IconReceipt size={16} className="shrink-0 text-clay" />
        <h2 className="font-sans text-[15px] font-semibold text-ink">Nota fiscal</h2>
      </div>
      <div className="px-5 py-1">
        <NfeBlock
          env="producao"
          rec={order.nfe}
          order={order}
          busy={busy === 'producao'}
          busyAction={busyAction}
          onAction={onAction}
        />
        <NfeBlock
          env="homologacao"
          rec={order.nfeTeste}
          order={order}
          busy={busy === 'homologacao'}
          busyAction={busyAction}
          onAction={onAction}
        />
        {error && (
          <p role="alert" className="py-2 text-[15px] text-red-700 sm:text-[12px]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
