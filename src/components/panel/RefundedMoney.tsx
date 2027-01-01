'use client';

import { collection, onSnapshot, query, where } from 'firebase/firestore';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { owedOnCancel, type RefundOrder } from '@/lib/returns/refund';
import { formatCurrency, formatDateTime } from '@/lib/utils/format';

interface Refund {
  status: 'processando' | 'feito' | 'falhou';
  cents: number;
  via?: 'abacatepay' | 'pix' | 'fora';
  at?: string;
  receiptUrl?: string;
}
interface ReturnEntry {
  id: string;
  type: 'troca' | 'devolucao';
  status: string;
  estorno?: Refund;
}

const METHOD_LABEL: Record<string, string> = {
  abacatepay: 'estorno pela AbacatePay',
  pix: 'PIX no CPF do cliente',
  fora: 'devolvido por fora',
};

/**
 * Pedido no painel: todo dinheiro que voltou (ou está voltando) para o
 * cliente, com valor, jeito e data. Estorno de cancelamento, devoluções e
 * diferenças de troca aparecem juntos, com o total no fim.
 */
export function RefundedMoney({
  order,
}: {
  order: {
    id: string;
    totalCents: number;
    troca?: RefundOrder['troca'];
    status: string;
    payment: { refundStatus?: string; refundedAt?: string | null; refundForReturn?: string };
  };
}) {
  const [returns, setReturns] = useState<ReturnEntry[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'returns'), where('orderId', '==', order.id)),
        s => setReturns(s.docs.map(d => ({ id: d.id, ...d.data() }) as ReturnEntry)),
        () => {},
      ),
    [order.id],
  );

  const rows: Array<{
    key: string;
    cents: number;
    titulo: string;
    detalhe: string;
    tom: 'ok' | 'andamento' | 'erro';
    comprovante?: string;
  }> = [];
  // Estorno do cancelamento (o de devolução aparece pela própria devolução).
  if (order.payment.refundStatus === 'done' && !order.payment.refundForReturn) {
    rows.push({
      key: 'cancel',
      cents: owedOnCancel(order),
      titulo: order.totalCents === 0 ? 'Valor da troca' : 'Estorno do pedido',
      detalhe: `${order.totalCents === 0 ? METHOD_LABEL.fora : METHOD_LABEL.abacatepay}${order.payment.refundedAt ? ` · ${formatDateTime(order.payment.refundedAt)}` : ''}`,
      tom: 'ok',
    });
  }
  for (const d of returns) {
    const e = d.estorno;
    if (!e) continue;
    const title = d.type === 'troca' ? 'Diferença da troca' : 'Devolução';
    if (e.status === 'feito') {
      rows.push({
        key: d.id,
        cents: e.cents,
        titulo: title,
        detalhe: `${METHOD_LABEL[e.via ?? 'fora']}${e.at ? ` · ${formatDateTime(e.at)}` : ''}`,
        tom: 'ok',
        comprovante: e.receiptUrl,
      });
    } else if (e.status === 'processando') {
      rows.push({ key: d.id, cents: e.cents, titulo: title, detalhe: 'em andamento na AbacatePay', tom: 'andamento' });
    } else {
      rows.push({
        key: d.id,
        cents: e.cents,
        titulo: title,
        detalhe: 'o banco recusou o PIX: devolva por fora em Trocas',
        tom: 'erro',
      });
    }
  }
  if (!rows.length) return null;
  const total = rows.filter(l => l.tom === 'ok').reduce((s, l) => s + l.cents, 0);

  return (
    <section
      aria-label="Dinheiro devolvido ao cliente"
      className="border border-mist bg-paper flex flex-col gap-3 rounded-2xl px-5 py-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[15px] font-bold text-faint sm:text-[13px]">Dinheiro devolvido ao cliente</p>
        <Link href="/painel/trocas" className="text-[15px] text-clay hover:text-clay-d sm:text-[12px]">
          Trocas
        </Link>
      </div>
      <ul className="flex flex-col divide-y divide-mist">
        {rows.map(l => (
          <li key={l.key} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-ink sm:text-[13px]">{l.titulo}</p>
              <p
                className={`text-[15px] sm:text-[12px] ${l.tom === 'erro' ? 'text-red-600' : l.tom === 'andamento' ? 'text-amber-700' : 'text-mid'}`}
              >
                {l.detalhe}
                {l.comprovante && (
                  <>
                    {' '}
                    ·{' '}
                    <a
                      href={l.comprovante}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2"
                    >
                      comprovante
                    </a>
                  </>
                )}
              </p>
            </div>
            <span
              className={`tabular-nums shrink-0 text-[15px] font-bold sm:text-[14px] ${l.tom === 'ok' ? 'text-ink' : 'text-faint'}`}
            >
              {formatCurrency(l.cents)}
            </span>
          </li>
        ))}
      </ul>
      <div className="border-mist flex items-baseline justify-between border-t pt-2">
        <span className="text-sm text-mid sm:text-[12.5px]">Total devolvido</span>
        <span className="tabular-nums text-[16px] font-bold text-ink">{formatCurrency(total)}</span>
      </div>
    </section>
  );
}
