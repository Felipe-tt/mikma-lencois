'use client';

import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { db } from '@/lib/firebase/db';
import { nfeDocUrl } from '@/lib/nfe/links';
import type { NfeRecord } from '@/lib/nfe/types';
import { callApi } from '@/lib/platform/callApi';

type Invoice = Pick<
  NfeRecord,
  'status' | 'numero' | 'mensagem' | 'authorizedAt' | 'docToken' | 'environment' | 'xmlPendente'
>;
interface ReturnEntry {
  id: string;
  type: 'troca' | 'devolucao';
  status: string;
  createdAt: string;
}

const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;
const STATUS: Record<string, string> = {
  autorizada: 'Autorizada',
  processando: 'Na SEFAZ, conferindo',
  erro: 'Recusada',
  pendente_dados: 'Faltam dados',
  denegada: 'Denegada',
};

/** DANFE e XML da nota que já saiu (o XML pode não ter vindo da SEFAZ). */
function docLinks(orderId: string, n: Invoice, key: string): Array<{ label: string; href: string }> {
  const pdf = nfeDocUrl(orderId, n, 'danfe', key);
  const xml = n.xmlPendente ? null : nfeDocUrl(orderId, n, 'xml', key);
  return [...(pdf ? [{ label: 'PDF', href: pdf }] : []), ...(xml ? [{ label: 'XML', href: xml }] : [])];
}

/**
 * Nota de devolução (entrada) para cada troca/devolução concluída e para o
 * pedido cancelado depois do prazo de cancelar a nota. Só aparece quando a
 * venda tem nota autorizada; mostra o estado de cada uma e o botão de emitir.
 */
export function ReturnInvoices({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Record<string, unknown> | null>(null);
  const [returns, setReturns] = useState<ReturnEntry[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [now] = useState(() => Date.now());

  useEffect(
    () =>
      onSnapshot(
        doc(db, 'orders', orderId),
        s => setOrder(s.data() ?? null),
        () => {},
      ),
    [orderId],
  );
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'returns'), where('orderId', '==', orderId)),
        s =>
          setReturns(s.docs.map(d => ({ id: d.id, ...d.data() }) as ReturnEntry).filter(d => d.status === 'concluida')),
        () => {},
      ),
    [orderId],
  );

  if (!order) return null;
  // Ambiente das notas: produção se a venda tem nota de produção, senão teste.
  const prod = (order.nfe as Invoice | undefined)?.status === 'autorizada';
  const sale = (prod ? order.nfe : order.nfeTeste) as Invoice | undefined;
  if (sale?.status !== 'autorizada') return null;
  const env = prod ? 'producao' : 'homologacao';
  const invoices = ((prod ? order.nfeDev : order.nfeDevTeste) ?? {}) as Record<string, Invoice>;

  const rows: Array<{ key: string; titulo: string }> = returns.map(d => ({
    key: d.id,
    titulo: d.type === 'troca' ? 'Troca (peças que voltaram)' : 'Devolução',
  }));
  const pastDeadline = sale.authorizedAt && now - Date.parse(sale.authorizedAt) > CANCEL_WINDOW_MS;
  if (order.status === 'cancelled' && pastDeadline) {
    rows.unshift({ key: 'cancelamento', titulo: 'Pedido cancelado (todas as peças)' });
  }
  if (!rows.length) return null;

  async function issue(key: string) {
    setBusy(key);
    setError('');
    try {
      const { res, data } = await callApi(`/api/orders/${orderId}/nfe-devolucao`, {
        method: 'POST',
        body: { devolucao: key, environment: env },
      });
      if (!res.ok) setError(data.error ?? 'Não foi possível emitir agora.');
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      setBusy('');
    }
  }

  return (
    <section
      aria-label="Nota fiscal de devolução"
      className="border border-mist bg-paper flex flex-col gap-3 rounded-2xl px-5 py-4"
    >
      <p className="text-[15px] font-bold text-faint sm:text-[13px]">
        Nota fiscal de devolução{prod ? '' : ' · teste'}
      </p>
      <ul className="flex flex-col divide-y divide-mist">
        {rows.map(l => {
          const n = invoices[l.key];
          const authorized = n?.status === 'autorizada';
          return (
            <li key={l.key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-ink sm:text-[13px]">{l.titulo}</p>
                <p
                  className={`text-[15px] sm:text-[12px] ${n?.status === 'erro' || n?.status === 'pendente_dados' ? 'text-red-600' : 'text-mid'}`}
                >
                  {n
                    ? `${STATUS[n.status] ?? n.status}${n.numero ? ` · nº ${n.numero}` : ''}${n.mensagem ? ` · ${n.mensagem}` : ''}`
                    : 'Ainda não emitida'}
                </p>
              </div>
              {authorized && (
                <div className="flex shrink-0 gap-2">
                  {docLinks(orderId, n, l.key).map(d => (
                    <a
                      key={d.label}
                      href={d.href}
                      aria-label={`${d.label} da nota de devolução`}
                      {...(d.label === 'PDF' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      className="border border-mist inline-flex min-h-11 items-center rounded-full px-3.5 text-[15px] font-bold text-ink transition-colors hover:border-ink sm:min-h-9 sm:text-[13px]"
                    >
                      {d.label}
                    </a>
                  ))}
                </div>
              )}
              {!authorized && (
                <button
                  type="button"
                  onClick={() => issue(l.key)}
                  disabled={!!busy}
                  className="border shrink-0 rounded-full border-ink px-3.5 py-2 text-[15px] font-bold text-ink transition-colors hover:bg-ink hover:text-paper disabled:opacity-50 sm:text-[13px]"
                >
                  {busy === l.key ? 'Emitindo…' : n ? 'Tentar de novo' : 'Emitir nota'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-[15px] text-red-600 sm:text-[12px]">
          {error}
        </p>
      )}
      <p className="text-[15px] text-faint sm:text-[12px]">
        Nota de entrada das peças devolvidas, com referência à nota da venda. CFOP e CSOSN em Configurações, Nota
        fiscal.
      </p>
    </section>
  );
}
