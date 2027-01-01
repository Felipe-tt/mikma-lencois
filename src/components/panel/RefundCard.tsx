'use client';

import { collection, doc, getDoc, getDocsFromServer, query, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { LoadFailed } from '@/components/ui/LoadFailed';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { abacateCharge, refundAmount, type OtherReturn, type RefundOrder } from '@/lib/returns/refund';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

export interface RefundView {
  status: 'processando' | 'feito' | 'falhou';
  cents: number;
  via?: 'abacatepay' | 'pix' | 'fora';
  at?: string;
  receiptUrl?: string;
  motivo?: string;
}

async function request(
  returnId: string,
  method: 'POST' | 'GET',
  mode?: 'abacatepay' | 'fora',
): Promise<{ error: string | null; estorno?: RefundView | null }> {
  if (!auth.currentUser) return { error: 'Sua sessão expirou. Entre de novo.' };
  try {
    const { res, data } = await callApi<{ estorno: RefundView | null }>(`/api/painel/trocas/${returnId}/estorno`, {
      method,
      ...(mode ? { body: { modo: mode } } : {}),
    });
    return res.ok
      ? { error: null, estorno: data.estorno }
      : { error: data.error ?? 'Não foi possível devolver o dinheiro agora.' };
  } catch {
    return { error: 'Sem conexão. Tente de novo.' };
  }
}

/** Pede a devolução do dinheiro de uma troca ou devolução já conferida. Devolve a mensagem de erro, se houver. */
export async function requestRefund(returnId: string, mode: 'abacatepay' | 'fora'): Promise<string | null> {
  return (await request(returnId, 'POST', mode)).error;
}

/**
 * Dinheiro de uma devolução (ou da sobra de uma troca) depois de conferir as
 * peças. A AbacatePay devolve sozinha: estorno do pedido inteiro, ou PIX
 * para o CPF do cliente quando é só uma parte. "Já devolvi" fica para
 * quando o PIX não puder sair (cliente sem chave no CPF).
 */
export function RefundCard({
  returnId,
  orderId,
  items,
  estorno,
  diferencaCents,
}: {
  returnId: string;
  orderId: string;
  items: Array<{ sku: string; quantity: number }>;
  estorno?: RefundView;
  /** Troca por peça mais barata: valor que sobra para devolver. */
  diferencaCents?: number;
}) {
  const [order, setOrder] = useState<RefundOrder | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [others, setOthers] = useState<OtherReturn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState<RefundView | null>(null);

  useEffect(() => {
    if (estorno?.status === 'feito') return;
    // As outras devoluções do pedido entram na conta (a última leva o frete). Do servidor:
    // a cópia do aparelho pode não ter a outra, e o valor sairia errado.
    Promise.all([
      getDoc(doc(db, 'orders', orderId)),
      getDocsFromServer(query(collection(db, 'returns'), where('orderId', '==', orderId))),
    ])
      .then(([o, all]) => {
        setOthers(all.docs.filter(d => d.id !== returnId).map(d => d.data() as OtherReturn));
        setOrder((o.data() as RefundOrder | undefined) ?? null);
      })
      .catch(() => setFailed(true));
  }, [orderId, returnId, estorno?.status, attempt]);

  // PIX enviado pode ser recusado depois pelo banco: confere uma vez.
  useEffect(() => {
    if (estorno?.status !== 'feito' || estorno.via !== 'pix') return;
    request(returnId, 'GET')
      .then(r => {
        if (r.estorno) setChecked(r.estorno);
      })
      .catch(() => {});
  }, [returnId, estorno?.status, estorno?.via]);

  const current = checked ?? estorno;

  if (current?.status === 'feito') {
    const methodLabel =
      current.via === 'abacatepay'
        ? 'Estorno pela AbacatePay, no mesmo meio do pagamento'
        : current.via === 'pix'
          ? 'PIX no CPF do cliente, pela AbacatePay'
          : 'Devolvido por fora (registrado pela equipe)';
    return (
      <div className="border mt-3 flex flex-col gap-0.5 rounded-xl border-emerald-200 bg-emerald-50 px-4 py-3">
        <p className="text-[15px] font-bold text-emerald-800 sm:text-[13px]">Dinheiro devolvido ao cliente</p>
        <p className="tabular-nums text-[20px] leading-tight font-bold text-emerald-900">
          {formatCurrency(current.cents)}
        </p>
        <p className="text-[15px] text-emerald-800 sm:text-[12px]">
          {methodLabel}
          {current.at
            ? ` · ${new Date(current.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE })}`
            : ''}
        </p>
        {current.receiptUrl && (
          <a
            href={current.receiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 self-start text-[15px] font-semibold text-emerald-800 underline underline-offset-2 sm:text-[12px]"
          >
            Ver comprovante
          </a>
        )}
      </div>
    );
  }
  // Sem isto o cartão sumia, e parecia que o dinheiro já tinha voltado.
  if (!order && failed) {
    return (
      <div className="mt-3">
        <LoadFailed
          what="o dinheiro desta devolução, que ainda não voltou para o cliente"
          onRetry={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}
        />
      </div>
    );
  }
  if (!order) return null;

  const amount = diferencaCents ? { cents: diferencaCents, inteira: false } : refundAmount(order, items, others);
  const fullRefund = !diferencaCents && amount.inteira && abacateCharge(order.payment).ok;

  async function refund(mode: 'abacatepay' | 'fora') {
    if (mode === 'fora') {
      const { confirmed } = await confirmDialog({
        message: `Já devolveu ${formatCurrency(amount.cents)} ao cliente?`,
        detail: 'Registra a devolução do dinheiro e avisa o cliente por e-mail.',
        confirmLabel: 'Já devolvi',
      });
      if (!confirmed) return;
    }
    setBusy(true);
    setError('');
    const err = await requestRefund(returnId, mode);
    if (err) setError(err);
    setBusy(false);
  }

  return (
    <div className="border mt-3 flex flex-col gap-2 rounded-xl border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-[15px] font-bold text-amber-800 sm:text-[13px]">Dinheiro a devolver</p>
      <p className="text-[15px] text-ink sm:text-[13px]">
        {current?.status === 'processando'
          ? `Devolução de ${formatCurrency(amount.cents)} em andamento na AbacatePay.`
          : current?.status === 'falhou'
            ? (current.motivo ?? 'O PIX não chegou ao cliente. Devolva por fora e registre.')
            : fullRefund
              ? `${formatCurrency(amount.cents)} voltam para o cliente pela AbacatePay, no mesmo meio do pagamento.`
              : `${formatCurrency(amount.cents)} voltam para o cliente por PIX, no CPF dele, pela AbacatePay.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {current?.status !== 'processando' && current?.status !== 'falhou' && (
          <button
            type="button"
            onClick={() => refund('abacatepay')}
            disabled={busy}
            className="rounded-full bg-ink px-3.5 py-2 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[13px]"
          >
            {busy ? 'Devolvendo…' : `Devolver ${formatCurrency(amount.cents)}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => refund('fora')}
          disabled={busy}
          className="text-[15px] text-mid underline underline-offset-2 hover:text-ink disabled:opacity-50 sm:text-[12px]"
        >
          Já devolvi por fora
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[15px] text-red-600 sm:text-[12px]">
          {error}
        </p>
      )}
    </div>
  );
}
