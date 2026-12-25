'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { PanelErrorState } from '@/components/painel/PanelErrorState';
import { IconCheck, IconPrint, IconSearch } from '@/components/ui/Icon';
import { useInventoryItems } from '@/lib/hooks/useInventoryItems';
import { bluetoothDisponivel, impressoraConectada, imprimirEtiquetas } from '@/lib/inventory/niimbot';
import { codigoLegivel, type Peca } from '@/lib/inventory/pecas';
import { callApi } from '@/lib/platform/callApi';
import { plural } from '@/lib/shared/plural';

import { primaryButton, secondaryButton, boxClass, stepTitle } from './estilos';
import { Notice, VariantCard, ChooseVariant, Pills } from './PecasUi';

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
  const [pieces, setPieces] = useState<Peca[]>([]);
  const [title, setTitle] = useState('');

  const chosen = items.find(i => i.id === sku);

  async function generate() {
    if (!chosen) return;
    setGenerating(true);
    setError('');
    try {
      const { res, data } = await callApi<{ pecas: Peca[] }>('/api/painel/pecas/entrada', {
        method: 'POST',
        body: { sku: chosen.id, quantidade: quantity, existente: existing },
      });
      if (!res.ok || !data.pecas) {
        setError(data.error ?? 'Não foi possível gerar as etiquetas.');
        return;
      }
      setPieces(data.pecas);
      setTitle(
        existing
          ? `${plural(data.pecas.length, 'etiqueta pronta', 'etiquetas prontas')}`
          : `${plural(data.pecas.length, 'peça entrou', 'peças entraram')} no estoque`,
      );
    } catch {
      setError('Sem conexão. Nada foi criado; tente de novo.');
    } finally {
      setGenerating(false);
    }
  }

  async function reprint() {
    if (!chosen) return;
    setGenerating(true);
    setError('');
    try {
      const { res, data } = await callApi<{ pecas: Peca[] }>(`/api/painel/pecas?sku=${encodeURIComponent(chosen.id)}`);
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

/** Uma variação: foto (toque amplia), nome, tamanho, cor e quantas há. */
const TONES = [
  { valor: 3, nome: 'Claro' },
  { valor: 4, nome: 'Normal' },
  { valor: 5, nome: 'Escuro' },
] as const;
const TONE_KEY = 'etiquetas-tom';

function readTone(): number {
  try {
    return Number(localStorage.getItem(TONE_KEY)) || 4;
  } catch {
    return 4;
  }
}

function PrintView({ pecas, titulo, onVoltar }: { pecas: Peca[]; titulo: string; onVoltar: () => void }) {
  const [images, setImages] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [printing, setPrinting] = useState(false);
  const [forSystem, setForSystem] = useState<number[] | null>(null);
  // Este bloco só aparece depois de gerar as etiquetas, já no navegador:
  // dá para ler o tom salvo e o Bluetooth direto na primeira renderização.
  const [tone, setTone] = useState(readTone);
  const [bluetooth] = useState(bluetoothDisponivel);
  const [connected, setConnected] = useState(impressoraConectada);
  const [showTone, setShowTone] = useState(false);
  const canvases = useRef<HTMLCanvasElement[]>([]);

  // O desenho (e o gerador de QR) só baixa quando há etiquetas para mostrar.
  useEffect(() => {
    let vivo = true;
    void import('@/lib/inventory/etiquetaPeca').then(({ desenharEtiqueta }) => {
      if (!vivo) return;
      canvases.current = pecas.map(p => desenharEtiqueta(document.createElement('canvas'), p));
      setImages(canvases.current.map(c => c.toDataURL('image/png')));
    });
    return () => {
      vivo = false;
    };
  }, [pecas]);

  function chooseTone(v: number) {
    setTone(v);
    try {
      localStorage.setItem(TONE_KEY, String(v));
    } catch {
      /* só preferência */
    }
  }

  async function printOnB1(indices: number[]) {
    setPrinting(true);
    setStatus('Conectando à impressora…');
    try {
      const list = indices.map(i => canvases.current[i]);
      await imprimirEtiquetas(list, n => setStatus(`Imprimindo ${n} de ${list.length}…`), tone);
      setConnected(impressoraConectada());
      setStatus(`Pronto: ${plural(list.length, 'etiqueta impressa', 'etiquetas impressas')}.`);
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      setConnected(impressoraConectada());
      setStatus(
        errName === 'NotFoundError'
          ? 'Nenhuma impressora escolhida. Ligue a B1 e tente de novo.'
          : 'A impressora não respondeu. Veja se está ligada e perto do celular.',
      );
    } finally {
      setPrinting(false);
    }
  }

  function printViaPhone(indices: number[]) {
    setForSystem(indices);
    document.body.classList.add('imprimindo-etiquetas');
    const finish = () => {
      document.body.classList.remove('imprimindo-etiquetas');
      setForSystem(null);
      window.removeEventListener('afterprint', finish);
    };
    window.addEventListener('afterprint', finish);
    // Espera o React pôr as imagens no body antes de abrir a impressão.
    setTimeout(() => window.print(), 50);
  }

  const allIndices = pecas.map((_, i) => i);
  const printPieces = (indices: number[]) => (bluetooth ? printOnB1(indices) : printViaPhone(indices));

  const printError = status.startsWith('Nenhuma') || status.startsWith('A impressora');
  return (
    <div className="flex flex-col gap-4">
      <div className={boxClass}>
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <IconCheck size={24} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[20px] leading-tight text-ink">{titulo}</p>
            <p className="mt-1 text-[15px] leading-snug text-mid">
              Agora é só imprimir e colar cada etiqueta na sua peça.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          {bluetooth && (
            <button
              type="button"
              onClick={() => printOnB1(allIndices)}
              disabled={printing || !images.length}
              className={`${primaryButton} flex-1`}
            >
              <IconPrint size={20} />
              {pecas.length === 1 ? 'Imprimir na B1' : `Imprimir as ${pecas.length} na B1`}
            </button>
          )}
          <button
            type="button"
            onClick={() => printViaPhone(allIndices)}
            disabled={printing || !images.length}
            className={bluetooth ? secondaryButton : `${primaryButton} flex-1`}
          >
            {bluetooth ? 'Outra impressora' : 'Imprimir'}
          </button>
        </div>
        {bluetooth &&
          (showTone ? (
            <div className="mt-4">
              <p className="mb-2 text-[15px] font-semibold text-ink">Cor da impressão</p>
              <Pills
                rotulo="Cor da impressão"
                opcoes={TONES.map(t => ({ valor: String(t.valor), nome: t.nome }))}
                valor={String(tone)}
                onChange={v => chooseTone(Number(v))}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowTone(true)}
              className="mt-3 w-full py-2 text-center text-[15px] font-semibold text-mid underline underline-offset-4 hover:text-ink sm:text-[14.5px]"
            >
              Saiu fraca ou borrada?
            </button>
          ))}
        {connected && !status && (
          <p className="mt-3 flex items-center gap-2 text-[15px] text-mid sm:text-[14px]">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Conectada: {connected}
          </p>
        )}
        {status && (
          <div className="mt-3">
            {printing ? (
              <p role="status" className="flex items-center gap-2 text-[15.5px] font-semibold text-ink">
                <span className="h-2 w-2 animate-pulse rounded-full bg-ink" />
                {status}
              </p>
            ) : (
              <Notice tipo={printError ? 'erro' : 'ok'} texto={status} />
            )}
          </div>
        )}
        {!bluetooth && (
          <p className="mt-3 text-[15px] text-mid sm:text-[14px]">
            Para usar a impressora B1, abra no Chrome do celular.
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {images.map((src, i) => (
          <div key={pecas[i].codigo} className="flex flex-col gap-1.5">
            <img
              src={src}
              alt={`Etiqueta ${codigoLegivel(pecas[i].codigo)}`}
              className="border border-mist bg-white w-full rounded-xl p-1.5 shadow-sm"
            />
            {pecas.length > 1 && (
              <button
                type="button"
                onClick={() => printPieces([i])}
                disabled={printing}
                className="border border-mist h-11 rounded-full text-[15px] font-semibold text-ink transition-colors hover:bg-warm hover:text-ink disabled:opacity-50 sm:text-[14px]"
              >
                Imprimir só esta
              </button>
            )}
          </div>
        ))}
      </div>

      <button type="button" onClick={onVoltar} className={secondaryButton}>
        Etiquetar outras peças
      </button>

      {forSystem &&
        createPortal(
          <div className="etiquetas-impressao">
            {forSystem.map(i => (
              <img key={pecas[i].codigo} src={images[i]} alt="" />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
