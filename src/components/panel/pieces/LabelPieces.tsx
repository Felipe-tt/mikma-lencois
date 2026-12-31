'use client';
import { useRef, useState } from 'react';

import { PanelErrorState } from '@/components/panel/PanelErrorState';
import { IconPrint, IconSearch } from '@/components/ui/Icon';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import type { Piece } from '@/lib/inventory/pieceCodes';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import { PrintView } from './LabelPrintView';
import { Notice, VariantCard, ChooseVariant } from './PiecesUi';
import { primaryButton, boxClass, stepTitle } from './styles';

interface Item {
  id: string;
  productId: string;
  productName?: string;
  sku: string;
  variant: { size: string; fabric: string; color: string; colorName?: string };
  quantity: number;
  productImage?: string;
}

/** Vem do inventário: etiquetar as peças dessa variação que estão sem etiqueta. */
export interface LabelStart {
  sku: string;
  quantidade: number;
  existente: boolean;
}

/** Entrada de peças com etiqueta, etiquetas do estoque atual e reimpressão. */
export function LabelPieces({ inicio }: { inicio?: LabelStart | null }) {
  const { items, loading, loadError } = useInventoryItems<Item>('pecas');
  const [choosing, setChoosing] = useState(false);
  const [sku, setSku] = useState(inicio?.sku ?? '');
  const [quantity, setQuantity] = useState(inicio?.quantidade ?? 1);
  // Texto livre enquanto digita: apagar o número para escrever outro fazia
  // o campo virar 1 na hora (e o 5 digitado em seguida virava 15).
  const [qtyText, setQtyText] = useState<string | null>(null);
  const [existing, setExisting] = useState(inicio?.existente ?? false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [title, setTitle] = useState('');

  const chosen = items.find(i => i.id === sku);
  const batch = useRef({ what: '', id: '' });

  async function generate() {
    if (!chosen) return;
    // Mesmo pedido, mesmo lote: tentar de novo não soma as peças outra vez.
    const what = `${chosen.id}|${quantity}|${existing}`;
    if (batch.current.what !== what) batch.current = { what, id: crypto.randomUUID() };
    setGenerating(true);
    setError('');
    try {
      const { res, data } = await callApi<{ pecas: Piece[] }>('/api/painel/pecas/entrada', {
        method: 'POST',
        body: { sku: chosen.id, quantidade: quantity, existente: existing, lote: batch.current.id },
      });
      if (!res.ok || !data.pecas) {
        setError(data.error ?? 'Não foi possível gerar as etiquetas.');
        return;
      }
      batch.current = { what: '', id: '' };
      setPieces(data.pecas);
      setTitle(
        existing
          ? `${plural(data.pecas.length, 'etiqueta pronta', 'etiquetas prontas')}`
          : `${plural(data.pecas.length, 'peça entrou', 'peças entraram')} no estoque`,
      );
    } catch {
      setError(
        'A internet falhou no meio. Toque de novo sem mudar a quantidade: se as peças já entraram, elas não somam outra vez.',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function reprint() {
    if (!chosen) return;
    setGenerating(true);
    setError('');
    try {
      const { res, data } = await callApi<{ pecas: Piece[] }>(`/api/painel/pecas?sku=${encodeURIComponent(chosen.id)}`);
      if (!res.ok || !data.pecas) {
        setError(data.error ?? 'Não foi possível buscar as etiquetas.');
        return;
      }
      if (!data.pecas.length) {
        setError('Nenhuma peça desta variação tem etiqueta ainda.');
        return;
      }
      setPieces(data.pecas);
      setTitle(`${plural(data.pecas.length, 'etiqueta pronta', 'etiquetas prontas')}`);
    } catch {
      setError('Sem conexão. Tente de novo.');
    } finally {
      setGenerating(false);
    }
  }

  if (loading) return <div className="skeleton h-72 rounded-2xl" />;
  if (loadError) return <PanelErrorState message="Não foi possível carregar o estoque." />;

  if (pieces.length) {
    return <PrintView pecas={pieces} titulo={title} onVoltar={() => setPieces([])} />;
  }

  const sources = [
    { existente: false, titulo: 'Sim, chegaram agora', texto: 'Somam no estoque' },
    { existente: true, titulo: 'Não, já estavam na loja', texto: 'Só ganham etiqueta' },
  ];

  return (
    <div className={`flex flex-col gap-4 ${chosen ? 'pb-28 lg:pb-0' : ''}`}>
      <section className={boxClass}>
        <Step n={1}>Qual peça?</Step>
        {chosen ? (
          <div className="mt-4 flex flex-col gap-3">
            <VariantCard item={chosen} ativo />
            <button
              type="button"
              onClick={() => setChoosing(true)}
              className="border border-mist h-12 rounded-full text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
            >
              Trocar de peça
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setChoosing(true)} className={`${primaryButton} mt-4 w-full`}>
            <IconSearch size={20} />
            Escolher a peça
          </button>
        )}
      </section>
      {choosing && (
        <ChooseVariant itens={items} titulo="Qual peça?" onEscolher={setSku} onFechar={() => setChoosing(false)} />
      )}

      {chosen && (
        <section className={`${boxClass} leitor-pop`}>
          <fieldset>
            <legend className="contents">
              <Step n={2}>Essas peças são novas?</Step>
            </legend>
            <div className="mt-4 grid gap-2">
              {sources.map(o => (
                <label
                  key={String(o.existente)}
                  className="border-mist flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition-[background-color,border-color,color] has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-paper"
                >
                  <input
                    type="radio"
                    name="origem"
                    checked={existing === o.existente}
                    onChange={() => setExisting(o.existente)}
                    className="peer sr-only"
                  />
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-current">
                    <span
                      className={`h-3 w-3 rounded-full bg-current ${existing === o.existente ? '' : 'opacity-0'}`}
                    />
                  </span>
                  <span>
                    <strong className="block text-[16px] leading-tight">{o.titulo}</strong>
                    <span className="mt-0.5 block text-[15px] opacity-75 sm:text-[14px]">{o.texto}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>
      )}

      {chosen && (
        <section className={`${boxClass} leitor-pop flex flex-col gap-4`}>
          <Step n={3}>
            <label htmlFor="qtd-etiquetas">Quantas etiquetas</label>
          </Step>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              aria-label="Uma a menos"
              onClick={() => setQuantity(q => Math.max(1, q - 1))}
              className="border-mist flex h-16 w-16 items-center justify-center rounded-full border-2 text-[28px] text-ink active:scale-95"
            >
              −
            </button>
            <input
              id="qtd-etiquetas"
              type="number"
              inputMode="numeric"
              min={1}
              max={200}
              value={qtyText ?? quantity}
              onFocus={e => e.currentTarget.select()}
              onChange={e => {
                setQtyText(e.target.value);
                const n = Math.floor(Number(e.target.value));
                if (e.target.value !== '' && Number.isFinite(n) && n >= 1) setQuantity(Math.min(200, n));
              }}
              onBlur={() => setQtyText(null)}
              className="font-display tabular-nums h-16 w-24 [appearance:textfield] rounded-2xl bg-warm text-center !text-[32px] text-ink focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              aria-label="Uma a mais"
              onClick={() => setQuantity(q => Math.min(200, q + 1))}
              className="border-mist flex h-16 w-16 items-center justify-center rounded-full border-2 text-[28px] text-ink active:scale-95"
            >
              +
            </button>
          </div>
        </section>
      )}

      {error && <Notice tipo="erro" texto={error} />}

      {chosen && (
        <button
          type="button"
          onClick={reprint}
          disabled={generating}
          className="self-center px-3 py-2 text-[15px] font-semibold text-mid underline underline-offset-4 hover:text-ink disabled:opacity-50 sm:text-[14.5px]"
        >
          Imprimir de novo as etiquetas desta peça
        </button>
      )}

      {chosen && (
        <div className="above-panel-tabbar border-mist fixed inset-x-0 z-30 border-t bg-paper/95 px-4 py-3 backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <button type="button" onClick={generate} disabled={generating} className={`${primaryButton} w-full`}>
            <IconPrint size={20} />
            {generating ? 'Gerando…' : `Gerar ${plural(quantity, 'etiqueta', 'etiquetas')}`}
          </button>
        </div>
      )}
    </div>
  );
}

/** Número do passo num círculo e a pergunta ao lado. */
function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[15px] font-bold text-paper">
        {n}
      </span>
      <span className={stepTitle}>{children}</span>
    </div>
  );
}
