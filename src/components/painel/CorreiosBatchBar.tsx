'use client';

import { useState } from 'react';

import { IconTruck } from '@/components/ui/Icon';
import { auth } from '@/lib/firebase/client';
import { callApi } from '@/lib/platform/callApi';
import type { Order } from '@/types';

type WithLabel = Order & { delivery: Order['delivery'] & { prePostagem?: { codigoObjeto: string } } };

const CORREIOS = new Set(['correios_pac', 'correios_sedex']);

/**
 * Etiquetas do dia em lote, na lista de pedidos: os pedidos dos Correios em
 * separação geram etiqueta (e coleta) de uma vez e saem num PDF só.
 */
export function CorreiosBatchBar({ orders }: { orders: Order[] }) {
  const separando = (orders as WithLabel[]).filter(
    o => o.status === 'preparing' && CORREIOS.has(o.delivery?.carrier ?? ''),
  );
  const semEtiqueta = separando.filter(o => !o.delivery?.prePostagem);
  const comEtiqueta = separando.filter(o => o.delivery?.prePostagem);
  const [busy, setBusy] = useState<'' | 'gerar' | 'imprimir'>('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'erro'; text: string } | null>(null);

  if (!separando.length) return null;

  // Baixar o PDF das etiquetas vem como arquivo: só ele monta o cabeçalho à mão.
  async function token() {
    const t = await auth.currentUser?.getIdToken();
    if (!t) throw new Error('Sua sessão expirou. Entre de novo.');
    return t;
  }

  async function generate() {
    setBusy('gerar');
    setMessage(null);
    try {
      const { res, data } = await callApi<{
        results: Array<{ orderId: string; codigoObjeto?: string; error?: string }>;
      }>('/api/painel/etiquetas', {
        method: 'POST',
        body: { orderIds: semEtiqueta.map(o => o.id), coleta: true },
      });
      if (!res.ok) {
        setMessage({ tone: 'erro', text: data.error ?? 'Não foi possível gerar as etiquetas.' });
        return;
      }
      const results = data.results ?? [];
      const falhas = results.filter(r => r.error);
      const ok = results.length - falhas.length;
      setMessage(
        falhas.length
          ? {
              tone: 'erro',
              text: `${ok} etiqueta${ok === 1 ? '' : 's'} gerada${ok === 1 ? '' : 's'}. Não deu em ${falhas.length}: ${falhas.map(f => `#${f.orderId.slice(-8).toUpperCase()} (${f.error})`).join('; ')}`,
            }
          : {
              tone: 'ok',
              text: `${ok} etiqueta${ok === 1 ? '' : 's'} gerada${ok === 1 ? '' : 's'} e coleta pedida aos Correios.`,
            },
      );
    } catch (err) {
      setMessage({
        tone: 'erro',
        text: err instanceof Error && err.message.includes('sessão') ? err.message : 'Sem conexão. Tente de novo.',
      });
    } finally {
      setBusy('');
    }
  }

  async function print() {
    // Abre a aba já no clique (senão o navegador bloqueia) e põe o PDF nela.
    const tab = window.open('', '_blank');
    setBusy('imprimir');
    setMessage(null);
    try {
      const res = await fetch(`/api/painel/etiquetas?pedidos=${comEtiqueta.map(o => o.id).join(',')}`, {
        headers: { Authorization: `Bearer ${await token()}` },
      });
      if (!res.ok) {
        tab?.close();
        setMessage({
          tone: 'erro',
          text: (await res.json().catch(() => ({}))).error ?? 'Não foi possível baixar as etiquetas.',
        });
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch {
      tab?.close();
      setMessage({ tone: 'erro', text: 'Sem conexão. Tente de novo.' });
    } finally {
      setBusy('');
    }
  }

  const n = (k: number, um: string, varios: string) => `${k} ${k === 1 ? um : varios}`;

  return (
    <section
      aria-label="Etiquetas dos Correios"
      className="border border-mist bg-paper mb-5 flex flex-col gap-3 rounded-xl px-4 py-3.5"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <IconTruck size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink sm:text-[13px]">Envios pelos Correios</p>
          <p className="text-[13px] text-mid sm:text-[12px]">
            {n(separando.length, 'pedido separando', 'pedidos separando')}
            {semEtiqueta.length
              ? ` · ${n(semEtiqueta.length, 'sem etiqueta', 'sem etiqueta')}`
              : ' · todos com etiqueta'}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        {semEtiqueta.length > 0 && (
          <button
            type="button"
            onClick={generate}
            disabled={!!busy}
            className="flex-1 rounded-xl bg-ink px-4 py-2.5 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50 sm:text-[13px]"
          >
            {busy === 'gerar'
              ? 'Falando com os Correios…'
              : `Gerar ${n(semEtiqueta.length, 'etiqueta', 'etiquetas')} e pedir coleta`}
          </button>
        )}
        {comEtiqueta.length > 0 && (
          <button
            type="button"
            onClick={print}
            disabled={!!busy}
            className="border flex-1 rounded-xl border-ink px-4 py-2.5 text-[15px] font-bold text-ink transition-colors hover:bg-warm disabled:opacity-50 sm:text-[13px]"
          >
            {busy === 'imprimir' ? 'Baixando…' : `Imprimir ${n(comEtiqueta.length, 'etiqueta', 'etiquetas')}`}
          </button>
        )}
      </div>
      {message && (
        <p
          role="status"
          className={`border rounded-xl px-3 py-2 text-[15px] sm:text-[12px] ${message.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}
        >
          {message.text}
        </p>
      )}
    </section>
  );
}
