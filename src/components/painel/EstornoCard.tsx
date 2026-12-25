'use client';

import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { auth } from '@/lib/firebase/client';
import { db } from '@/lib/firebase/db';
import { callApi } from '@/lib/platform/callApi';
import { cobrancaAbacate, valorDaDevolucao, type PedidoParaEstorno } from '@/lib/returns/estorno';
import { formatCurrency, TIME_ZONE } from '@/lib/utils/format';

export interface EstornoView {
  status: 'processando' | 'feito' | 'falhou';
  cents: number;
  via?: 'abacatepay' | 'pix' | 'fora';
  at?: string;
  receiptUrl?: string;
  motivo?: string;
}

async function chamar(
  returnId: string,
  method: 'POST' | 'GET',
  modo?: 'abacatepay' | 'fora',
): Promise<{ error: string | null; estorno?: EstornoView | null }> {
  if (!auth.currentUser) return { error: 'Sua sessão expirou. Entre de novo.' };
  try {
    const { res, data } = await callApi<{ estorno: EstornoView | null }>(`/api/painel/trocas/${returnId}/estorno`, {
      method,
      ...(modo ? { body: { modo } } : {}),
    });
    return res.ok
      ? { error: null, estorno: data.estorno }
      : { error: data.error ?? 'Não foi possível devolver o dinheiro agora.' };
  } catch {
    return { error: 'Sem conexão. Tente de novo.' };
  }
}

/** Pede a devolução do dinheiro de uma troca ou devolução já conferida. Devolve a mensagem de erro, se houver. */
export async function pedirEstorno(returnId: string, modo: 'abacatepay' | 'fora'): Promise<string | null> {
  return (await chamar(returnId, 'POST', modo)).error;
}

/**
 * Dinheiro de uma devolução (ou da sobra de uma troca) depois de conferir as
 * peças. A AbacatePay devolve sozinha: estorno do pedido inteiro, ou PIX
 * para o CPF do cliente quando é só uma parte. "Já devolvi" fica para
 * quando o PIX não puder sair (cliente sem chave no CPF).
 */
export function EstornoCard({
  returnId,
  orderId,
  items,
  estorno,
  diferencaCents,
}: {
  returnId: string;
  orderId: string;
  items: Array<{ sku: string; quantity: number }>;
  estorno?: EstornoView;
  /** Troca por peça mais barata: valor que sobra para devolver. */
  diferencaCents?: number;
}) {
  const [order, setOrder] = useState<PedidoParaEstorno | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conferido, setConferido] = useState<EstornoView | null>(null);

  useEffect(() => {
    if (estorno?.status === 'feito') return;
    getDoc(doc(db, 'orders', orderId))
      .then(s => setOrder((s.data() as PedidoParaEstorno | undefined) ?? null))
      .catch(() => {});
  }, [orderId, estorno?.status]);

  // PIX enviado pode ser recusado depois pelo banco: confere uma vez.
  useEffect(() => {
    if (estorno?.status !== 'feito' || estorno.via !== 'pix') return;
    chamar(returnId, 'GET')
      .then(r => {
        if (r.estorno) setConferido(r.estorno);
      })
      .catch(() => {});
  }, [returnId, estorno?.status, estorno?.via]);

  const atual = conferido ?? estorno;

  if (atual?.status === 'feito') {
    const como =
      atual.via === 'abacatepay'
        ? 'Estorno pela AbacatePay, no mesmo meio do pagamento'
        : atual.via === 'pix'
          ? 'PIX no CPF do cliente, pela AbacatePay'
          : 'Devolvido por fora (registrado pela equipe)';
    return (
      <div className="border mt-3 flex flex-col gap-0.5 rounded-xl border-emerald-200 bg-emerald-50 px-4 py-3">
        <p className="text-[15px] font-bold text-emerald-800 sm:text-[13px]">Dinheiro devolvido ao cliente</p>
        <p className="tabular-nums text-[20px] leading-tight font-bold text-emerald-900">
          {formatCurrency(atual.cents)}
        </p>
        <p className="text-[13px] text-emerald-800 sm:text-[12px]">
          {como}
          {atual.at
            ? ` · ${new Date(atual.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE })}`
            : ''}
        </p>
        {atual.receiptUrl && (
          <a
            href={atual.receiptUrl}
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
  if (!order) return null;

  const valor = diferencaCents ? { cents: diferencaCents, inteira: false } : valorDaDevolucao(order, items);
  const estornoTotal = !diferencaCents && valor.inteira && cobrancaAbacate(order.payment).ok;

  async function devolver(modo: 'abacatepay' | 'fora') {
    if (modo === 'fora') {
      const { confirmed } = await confirmDialog({
        message: `Já devolveu ${formatCurrency(valor.cents)} ao cliente?`,
        detail: 'Registra a devolução do dinheiro e avisa o cliente por e-mail.',
        confirmLabel: 'Já devolvi',
      });
      if (!confirmed) return;
    }
    setBusy(true);
    setError('');
    const err = await pedirEstorno(returnId, modo);
    if (err) setError(err);
    setBusy(false);
  }

  return (
    <div className="border mt-3 flex flex-col gap-2 rounded-xl border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-[15px] font-bold text-amber-800 sm:text-[13px]">Dinheiro a devolver</p>
      <p className="text-[15px] text-ink sm:text-[13px]">
        {atual?.status === 'processando'
          ? `Devolução de ${formatCurrency(valor.cents)} em andamento na AbacatePay.`
          : atual?.status === 'falhou'
            ? (atual.motivo ?? 'O PIX não chegou ao cliente. Devolva por fora e registre.')
            : estornoTotal
              ? `${formatCurrency(valor.cents)} voltam para o cliente pela AbacatePay, no mesmo meio do pagamento.`
              : `${formatCurrency(valor.cents)} voltam para o cliente por PIX, no CPF dele, pela AbacatePay.`}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {atual?.status !== 'processando' && atual?.status !== 'falhou' && (
          <button
            type="button"
            onClick={() => devolver('abacatepay')}
            disabled={busy}
            className="rounded-full bg-ink px-3.5 py-2 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[13px]"
          >
            {busy ? 'Devolvendo…' : `Devolver ${formatCurrency(valor.cents)}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => devolver('fora')}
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
