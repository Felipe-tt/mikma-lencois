'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { IconCheck, IconPrint } from '@/components/ui/Icon';
import { bluetoothAvailable, connectedPrinter, printLabels } from '@/lib/inventory/niimbot';
import { readableCode, type Piece } from '@/lib/inventory/pieceCodes';
import { plural } from '@/lib/shared/plural';

import { Notice, Pills } from './PiecesUi';
import { primaryButton, secondaryButton, boxClass } from './styles';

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

export function PrintView({ pecas, titulo, onVoltar }: { pecas: Piece[]; titulo: string; onVoltar: () => void }) {
  const [images, setImages] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [printing, setPrinting] = useState(false);
  const [forSystem, setForSystem] = useState<number[] | null>(null);
  // Este bloco só aparece depois de gerar as etiquetas, já no navegador:
  // dá para ler o tom salvo e o Bluetooth direto na primeira renderização.
  const [tone, setTone] = useState(readTone);
  const [bluetooth] = useState(bluetoothAvailable);
  const [connected, setConnected] = useState(connectedPrinter);
  const [showTone, setShowTone] = useState(false);
  const canvases = useRef<HTMLCanvasElement[]>([]);

  // O desenho (e o gerador de QR) só baixa quando há etiquetas para mostrar.
  useEffect(() => {
    let vivo = true;
    void import('@/lib/inventory/pieceLabel').then(({ drawLabel }) => {
      if (!vivo) return;
      canvases.current = pecas.map(p => drawLabel(document.createElement('canvas'), p));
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
      await printLabels(list, n => setStatus(`Imprimindo ${n} de ${list.length}…`), tone);
      setConnected(connectedPrinter());
      setStatus(`Pronto: ${plural(list.length, 'etiqueta impressa', 'etiquetas impressas')}.`);
    } catch (err) {
      const errName = err instanceof Error ? err.name : '';
      setConnected(connectedPrinter());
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
              alt={`Etiqueta ${readableCode(pecas[i].codigo)}`}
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
