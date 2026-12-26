'use client';

import { useEffect, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { callApi } from '@/lib/platform/callApi';

export interface PrePostingView {
  id: string;
  codigoObjeto: string;
  coleta: boolean;
  createdAt: string;
}

/**
 * Etiqueta e coleta dos Correios pelo contrato, direto do pedido: gera o
 * código de rastreio, pede para os Correios buscarem na loja e imprime a
 * etiqueta. Sem Portal Postal.
 */
export function CorreiosLabelCard({
  orderId,
  user,
  prePostagem,
  onCode,
}: {
  orderId: string;
  user: { getIdToken: () => Promise<string> };
  prePostagem?: PrePostingView;
  /** Código de rastreio da etiqueta, para já preencher o despacho. */
  onCode: (code: string) => void;
}) {
  const [busy, setBusy] = useState<'' | 'gerar' | 'imprimir' | 'cancelar'>('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (prePostagem?.codigoObjeto) onCode(prePostagem.codigoObjeto);
  }, [prePostagem?.codigoObjeto, onCode]);

  const url = `/api/painel/pedidos/${orderId}/etiqueta`;
  // A etiqueta em PDF vem como arquivo; só ela monta o cabeçalho à mão.
  const auth = async () => ({ Authorization: `Bearer ${await user.getIdToken()}` });

  async function generate(withPickup: boolean) {
    setBusy('gerar');
    setError('');
    try {
      const { res, data } = await callApi(url, { method: 'POST', body: { coleta: withPickup } });
      if (!res.ok) setError(data.error ?? 'Não foi possível gerar a etiqueta. Tente de novo.');
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      setBusy('');
    }
  }

  async function print() {
    // Abre a aba já no clique (senão o navegador bloqueia) e põe o PDF nela.
    const tab = window.open('', '_blank');
    setBusy('imprimir');
    setError('');
    try {
      const res = await fetch(url, { headers: await auth() });
      if (!res.ok) {
        tab?.close();
        setError((await res.json().catch(() => ({}))).error ?? 'Não foi possível baixar a etiqueta.');
        return;
      }
      const blob = URL.createObjectURL(await res.blob());
      if (tab) tab.location.replace(blob);
      else window.location.assign(blob);
    } catch {
      tab?.close();
      setError('Sem conexão. Tente de novo.');
    } finally {
      setBusy('');
    }
  }

  async function cancel() {
    const { confirmed } = await confirmDialog({
      message: 'Cancelar esta etiqueta?',
      detail: prePostagem?.coleta
        ? 'O código de rastreio deixa de valer. Se a coleta já foi agendada, avise os Correios caso eles ainda passem na loja.'
        : 'O código de rastreio deixa de valer e você pode gerar outra.',
      confirmLabel: 'Cancelar etiqueta',
      cancelLabel: 'Manter a etiqueta',
      variant: 'danger',
    });
    if (!confirmed) return;
    setBusy('cancelar');
    setError('');
    try {
      const { res, data } = await callApi(url, { method: 'DELETE' });
      if (!res.ok) setError(data.error ?? 'Não foi possível cancelar.');
      else onCode('');
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      setBusy('');
    }
  }

  if (!prePostagem) {
    return (
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => generate(true)}
          disabled={!!busy}
          className="min-h-12 w-full rounded-xl bg-ink py-3 text-[15px] font-bold text-paper transition-colors hover:bg-ink/80 disabled:opacity-50"
        >
          {busy === 'gerar' ? 'Falando com os Correios…' : 'Gerar etiqueta e pedir coleta'}
        </button>
        <button
          type="button"
          onClick={() => generate(false)}
          disabled={!!busy}
          className="min-h-12 self-center px-2 text-[15px] text-mid underline underline-offset-2 hover:text-ink disabled:opacity-50 sm:text-[14px]"
        >
          Só gerar a etiqueta (eu levo à agência)
        </button>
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

  return (
    <div className="border border-mist bg-white flex flex-col gap-2.5 rounded-xl px-4 py-3 dark:bg-warm">
      <div className="min-w-0">
        <p className="text-[15px] text-mid sm:text-[13px]">Etiqueta dos Correios</p>
        <p className="font-mono text-[16px] font-bold tracking-wide text-ink">{prePostagem.codigoObjeto}</p>
        <p className="mt-0.5 text-[15px] text-mid sm:text-[14px]">
          {prePostagem.coleta
            ? 'Coleta pedida: os Correios passam na loja para buscar.'
            : 'Sem coleta: leve o pacote a uma agência.'}
        </p>
      </div>
      <button
        type="button"
        onClick={print}
        disabled={!!busy}
        className="border min-h-12 w-full rounded-xl border-ink py-2.5 text-[15px] font-bold text-ink transition-colors hover:bg-warm disabled:opacity-50"
      >
        {busy === 'imprimir' ? 'Baixando a etiqueta…' : 'Imprimir etiqueta'}
      </button>
      {/* Antes um "Cancelar" miúdo ao lado do código: não dizia o que
          cancelava (a etiqueta ou o pedido?) e ficava fácil de tocar sem querer. */}
      <button
        type="button"
        onClick={cancel}
        disabled={!!busy}
        className="min-h-12 self-center px-2 text-[15px] text-mid underline underline-offset-2 transition-colors hover:text-red-700 disabled:opacity-50 sm:text-[14px]"
      >
        {busy === 'cancelar' ? 'Cancelando…' : 'Cancelar esta etiqueta'}
      </button>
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
