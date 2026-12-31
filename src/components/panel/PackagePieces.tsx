'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { LabelScanner, type ScanResult } from '@/components/panel/LabelScanner';
import { Notice, ProductPhoto } from '@/components/panel/pieces/PiecesUi';
import { IconBox, IconCamera, IconCheck, IconX } from '@/components/ui/Icon';
import { variantLabel } from '@/lib/catalog/variantLabel';
import { beep } from '@/lib/inventory/beep';
import { expandStockLines } from '@/lib/inventory/orderStockLines';
import { readableCode, type Piece } from '@/lib/inventory/pieceCodes';
import { callApi } from '@/lib/platform/callApi';
import type { Order } from '@/types';

const PACKING = new Set(['paid', 'preparing']);

/**
 * Conferência do pacote pelas etiquetas: bipa cada peça antes de fechar a
 * caixa e o painel recusa tamanho ou cor errados e peça a mais. Opcional;
 * peças sem etiqueta seguem sem conferência.
 */
export function PackagePieces({ order }: { order: Pick<Order, 'id' | 'status' | 'items'> }) {
  const [pieces, setPieces] = useState<Piece[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const packing = PACKING.has(order.status);

  // Antes, falha ao carregar deixava o card mudo, como se nada tivesse sido
  // bipado. Agora mostra o erro e um botão pra tentar de novo.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let vivo = true;
    callApi<{ pecas: Piece[] }>(`/api/painel/pecas?pedido=${encodeURIComponent(order.id)}`)
      .then(({ res, data }) => {
        if (!vivo) return;
        if (res.ok) {
          setPieces(data.pecas ?? []);
          setLoadError(null);
        } else setLoadError(data.error ?? 'Não foi possível carregar as peças deste pedido.');
      })
      .catch(() => {
        if (vivo) setLoadError('Sem conexão. Não foi possível carregar as peças deste pedido.');
      });
    return () => {
      vivo = false;
    };
  }, [order.id, attempt]);

  // Uma linha por variação do pacote, com a fronha trocada separada.
  const rows = useMemo(
    () =>
      expandStockLines(order.items).map(l => {
        const item = order.items.find(i => i.sku === l.sku);
        const productName = item ? item.productName : 'Fronha trocada';
        const detail = item ? variantLabel(item.variant) : (order.items.find(i => i.swapSku === l.sku)?.note ?? '');
        const productId = item?.productId ?? l.sku.slice(0, l.sku.lastIndexOf('_'));
        const skuScanned = (pieces ?? []).filter(p => p.sku === l.sku).length;
        return { ...l, nome: productName, detalhe: detail, bipadas: skuScanned, productId, image: item?.image };
      }),
    [order.items, pieces],
  );
  const total = rows.reduce((n, l) => n + l.quantity, 0);
  const scanned = pieces?.length ?? 0;
  const complete = total > 0 && rows.every(l => l.bipadas >= l.quantity);

  /** `curto`: o que aparece em cima do código, na câmera; `codigo`: de qual etiqueta é. */
  const signal = useCallback((kind: 'ok' | 'erro', text: string, short = text, code?: string) => {
    beep(kind);
    setResult(r => ({ tipo: kind, n: (r?.n ?? 0) + 1, texto: short, codigo: code }));
    setNotice({ tipo: kind, texto: text });
  }, []);

  const piecesRef = useRef(pieces);
  useEffect(() => {
    piecesRef.current = pieces;
  }, [pieces]);

  const onRead = useCallback(
    async (code: string) => {
      if (piecesRef.current?.some(p => p.codigo === code)) {
        signal('erro', 'Essa peça já está neste pacote.', undefined, code);
        return;
      }
      try {
        const { res, data } = await callApi<{ peca: Piece }>('/api/painel/pecas/pedido', {
          method: 'POST',
          body: { orderId: order.id, codigo: code, acao: 'ligar' },
        });
        if (!res.ok || !data.peca) {
          signal('erro', data.error ?? 'Não foi possível conferir a peça.', undefined, code);
          return;
        }
        const piece = data.peca;
        setPieces(l => [...(l ?? []).filter(p => p.codigo !== piece.codigo), piece]);
        signal('ok', `Certa: ${piece.produto} · ${piece.variacao}`, `${piece.produto} · ${piece.variacao}`, code);
      } catch {
        signal('erro', 'Sem conexão. Bipe de novo.', 'Sem conexão', code);
      }
    },
    [order.id, signal],
  );

  async function release(code: string) {
    try {
      const { res, data } = await callApi('/api/painel/pecas/pedido', {
        method: 'POST',
        body: { orderId: order.id, codigo: code, acao: 'soltar' },
      });
      if (!res.ok) {
        setNotice({ tipo: 'erro', texto: data.error ?? 'Não foi possível tirar a peça.' });
        return;
      }
      setPieces(l => (l ?? []).filter(p => p.codigo !== code));
      setNotice(null);
    } catch {
      setNotice({ tipo: 'erro', texto: 'Sem conexão. Tente de novo.' });
    }
  }

  // Pedido que já saiu sem peças bipadas: nada a mostrar.
  if (!packing && !scanned && !loadError) return null;

  return (
    <section className="border border-mist bg-paper overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2.5 px-5 pt-4 pb-1">
        <IconBox size={16} className="shrink-0 text-clay" />
        <h2 className="flex-1 font-sans text-[15px] font-semibold text-ink">Conferir o pacote</h2>
        {pieces && (
          <span className={`text-[15px] font-semibold sm:text-[12px] ${complete ? 'text-emerald-700' : 'text-faint'}`}>
            {scanned} de {total}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3 px-5 pt-2 pb-4">
        {total > 0 && (
          <div className="h-1.5 overflow-hidden rounded-full bg-warm" aria-hidden="true">
            {/* Barra cheia deslocada para a esquerda: anima só o translate,
                sem recalcular layout a cada bipe. */}
            <div
              className={`h-full w-full rounded-full transition-[translate,background-color] duration-300 ease-out ${complete ? 'bg-emerald-600' : 'bg-ink'}`}
              style={{ translate: `${Math.min(100, Math.round((scanned / total) * 100)) - 100}% 0` }}
            />
          </div>
        )}
        {loadError && !pieces && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-[15px] text-red-900 sm:text-[13.5px] dark:bg-red-950/40 dark:text-red-200"
          >
            <p className="font-semibold">{loadError}</p>
            <p>Enquanto isso, não dá pra saber quais peças já foram bipadas.</p>
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                setAttempt(n => n + 1);
              }}
              className="self-start rounded-full bg-ink px-4 py-2 text-[15px] font-semibold text-paper hover:bg-ink/85 sm:text-[13px]"
            >
              Tentar de novo
            </button>
          </div>
        )}
        {complete ? (
          <p className="leitor-pop flex items-center gap-2.5 rounded-xl bg-emerald-50 px-3.5 py-3 text-[15px] font-semibold text-emerald-900 sm:text-[13.5px] dark:bg-emerald-950/40 dark:text-emerald-200">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <IconCheck size={13} />
            </span>
            Pacote conferido: todas as peças certas.
          </p>
        ) : (
          packing && <p className="text-[15px] text-mid">Bipe cada peça antes de fechar a caixa.</p>
        )}

        <ul className="divide-y divide-mist">
          {rows.map(l => (
            <li key={l.sku} className="flex items-center gap-3 py-3">
              <ProductPhoto productId={l.productId} src={l.image || undefined} nome={l.nome} detalhe={l.detalhe} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[15px] leading-tight font-semibold text-ink">{l.nome}</span>
                <span className="mt-0.5 block truncate text-[15px] text-mid sm:text-[13.5px]">{l.detalhe}</span>
              </span>
              <span
                className={`tabular-nums flex h-10 min-w-10 shrink-0 items-center justify-center rounded-full px-2 text-[15px] font-bold transition-colors sm:text-[14px] ${l.bipadas >= l.quantity ? 'bg-emerald-600 text-white' : 'bg-warm text-ink'}`}
              >
                <span aria-hidden="true" className="flex">
                  {l.bipadas >= l.quantity ? <IconCheck size={18} /> : `${l.bipadas}/${l.quantity}`}
                </span>
                <span className="sr-only">
                  {l.bipadas >= l.quantity ? 'Conferida' : `${l.bipadas} de ${l.quantity}`}
                </span>
              </span>
            </li>
          ))}
        </ul>

        {scanned > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pieces!.map(p => (
              <span
                key={p.codigo}
                className="inline-flex items-center gap-1 rounded-full bg-warm py-1 pr-1 pl-2.5 font-mono text-sm tracking-wide text-ink sm:text-[12px]"
              >
                {readableCode(p.codigo)}
                {packing && (
                  <button
                    type="button"
                    onClick={() => release(p.codigo)}
                    aria-label={`Tirar ${readableCode(p.codigo)} do pacote`}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-faint hover:bg-paper hover:text-ink"
                  >
                    <IconX size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {notice && <Notice key={result?.n} {...notice} />}

        {/* Sem a lista carregada, bipar mostraria contagem errada. */}
        {packing &&
          !complete &&
          !(loadError && !pieces) &&
          (expanded ? (
            <>
              <LabelScanner onCodigo={onRead} retorno={result} />
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="text-[15px] font-semibold text-faint underline underline-offset-2 sm:text-[12.5px]"
              >
                Fechar leitor
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper transition-[background-color,scale] hover:bg-ink/85 active:scale-[.98] sm:text-[14px]"
            >
              <IconCamera size={18} />
              Bipar peças do pacote
            </button>
          ))}
      </div>
    </section>
  );
}
