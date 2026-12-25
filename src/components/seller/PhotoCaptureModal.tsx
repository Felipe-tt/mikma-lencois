'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useFullscreenOverlay } from '@/lib/hooks/useFullscreenOverlay';
import { vibrate } from '@/lib/shared/haptics';

interface Props {
  onDone: (photos: Array<{ dataUrl: string; blob: Blob }>) => void;
  onClose: () => void;
}

/**
 * Desenha a imagem já compressa num canvas e devolve blob + dataUrl.
 * Recebe um ImageBitmap (já orientado corretamente) ou um HTMLImageElement
 * (fallback, sem garantia de orientação correta).
 */
function drawAndExport(source: ImageBitmap | HTMLImageElement, maxW: number): Promise<{ blob: Blob; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const srcW = 'width' in source ? source.width : 0;
    const srcH = 'height' in source ? source.height : 0;
    const scale = Math.min(1, maxW / srcW);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(srcW * scale);
    canvas.height = Math.round(srcH * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    const tryFmt = (fmt: string, q: number) => new Promise<Blob | null>(res => canvas.toBlob(b => res(b), fmt, q));
    (async () => {
      let blob = await tryFmt('image/webp', 0.75);
      if (!blob || blob.size < 100) blob = await tryFmt('image/jpeg', 0.72);
      if (!blob) return reject(new Error('compress failed'));
      const r = new FileReader();
      r.onload = () => resolve({ blob: blob!, dataUrl: r.result as string });
      r.onerror = reject;
      r.readAsDataURL(blob);
    })();
  });
}

/**
 * Comprime e corrige orientação da foto antes de salvar.
 *
 * Fotos tiradas em retrato no celular costumam vir com os pixels em
 * paisagem + uma tag EXIF de orientação dizendo "gire 90°", é assim que
 * câmeras evitam reprocessar a imagem na hora da captura. canvas.drawImage
 * IGNORA essa tag por padrão, então sem tratamento a foto salva vira de
 * lado mesmo aparecendo reta no preview do seletor de arquivo do sistema.
 *
 * createImageBitmap com imageOrientation: 'from-image' resolve isso nativa-
 * mente (suportado em Chrome/Edge/Firefox/Safari recentes). Em navegadores
 * sem suporte à opção, cai pro método antigo via <img>, sem garantia de
 * orientação correta, mas pelo menos não quebra a funcionalidade.
 */
async function compressImage(file: File, maxW = 900): Promise<{ blob: Blob; dataUrl: string }> {
  if ('createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const result = await drawAndExport(bitmap, maxW);
      bitmap.close();
      return result;
    } catch {
      // Alguns navegadores aceitam a opção mas falham silenciosamente em
      // certos formatos, cai pro fallback abaixo.
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      drawAndExport(img, maxW)
        .then(resolve, reject)
        .finally(() => URL.revokeObjectURL(url));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image load failed'));
    };
    img.src = url;
  });
}

/**
 * Modal de captura de foto — captura contínua.
 *
 * Em vez de abrir/fechar esse modal pra cada foto (o fluxo antigo: tirar
 * 1 foto fechava o modal, precisava reabrir pra próxima — péssimo pra
 * quem cadastra muitos produtos e tira 3-5 fotos de cada), agora o modal
 * fica aberto entre capturas: tira, aparece na tirinha, tira de novo,
 * só fecha quando a pessoa decidir ("Concluir"). O loop de câmera nativa
 * do Android é rápido, é só a gente que não devia interromper ele a
 * cada foto.
 */
export function PhotoCaptureModal({ onDone, onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [captured, setCaptured] = useState<Array<{ dataUrl: string; blob: Blob }>>([]);
  const viewportHeight = useFullscreenOverlay();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      if (captured.length > 0) onDone(captured);
      onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [captured, onDone, onClose]);

  async function handleFiles(files: FileList) {
    setBusy(true);
    setError('');
    try {
      // 1600 de largura: com 800, foto deitada ficava abaixo dos 500 px de
      // altura que o Google Shopping exige.
      const results = await Promise.all(Array.from(files).map(f => compressImage(f, 1600)));
      setCaptured(prev => [...prev, ...results]);
      // Vibração curta confirma a captura sem precisar olhar pra tela —
      // útil segurando o celular na mão apontado pro produto. Só existe
      // no Android (iOS Safari não implementa Vibration API), sem problema
      // já que é só um toque extra, não uma dependência funcional.
      vibrate(15);
    } catch {
      setError('Não foi possível processar essa foto. Tente outra.');
    } finally {
      setBusy(false);
      // Permite tirar a mesma foto/arquivo de novo depois (o browser não
      // dispara onChange se o valor não mudar).
      if (fileRef.current) fileRef.current.value = '';
      if (galleryRef.current) galleryRef.current.value = '';
    }
  }

  function removeCaptured(i: number) {
    setCaptured(prev => prev.filter((_, idx) => idx !== i));
  }

  // Fechar por qualquer caminho (botão, toque fora, Esc) guarda as fotos já
  // tiradas: antes um toque fora sem querer jogava todas fora. Para tirar
  // uma foto, é o X dela.
  function finish() {
    if (captured.length > 0) onDone(captured);
    onClose();
  }

  return createPortal(
    <div
      className="overlay-enter fixed inset-0 z-[70] flex h-[100dvh] flex-col bg-black"
      style={viewportHeight ? { height: viewportHeight } : undefined}
      onClick={finish}
    >
      <div className="flex shrink-0 items-center justify-between px-4 py-3 text-white">
        <span className="text-[15px] font-semibold sm:text-sm">
          Foto do produto {captured.length > 0 && `· ${captured.length}`}
        </span>
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            finish();
          }}
          className="-mr-2 px-3 py-2 text-[15px] font-semibold text-white/80 hover:text-white sm:text-[13px]"
        >
          Fechar
        </button>
      </div>

      {captured.length > 0 && (
        <div className="flex shrink-0 gap-2.5 overflow-x-auto px-4 pt-3 pb-3" onClick={e => e.stopPropagation()}>
          {captured.map((c, i) => (
            <div key={i} className="relative shrink-0 first:ml-0">
              <img
                src={c.dataUrl}
                alt=""
                className="border h-[68px] w-[68px] rounded-xl border-white/15 object-cover shadow-lg shadow-black/40"
              />
              <button
                onClick={() => removeCaptured(i)}
                className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow-md ring-2 ring-black transition-transform active:scale-90"
                aria-label="Remover foto"
              >
                <svg
                  aria-hidden="true"
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4">
        {busy ? (
          <div className="flex flex-col items-center gap-3 text-white/70">
            <span className="spinner" />
            <span className="text-[15px] sm:text-sm">Processando foto…</span>
          </div>
        ) : (
          <div className="flex w-full max-w-xs flex-col items-center gap-4" onClick={e => e.stopPropagation()}>
            {error && (
              <p className="border w-full rounded-lg border-red-800/50 bg-red-950/40 px-3 py-2 text-center text-[15px] text-red-300 sm:text-xs">
                {error}
              </p>
            )}
            <label className="w-full cursor-pointer">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={e => e.target.files && e.target.files.length > 0 && handleFiles(e.target.files)}
              />
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-white/30 px-6 py-14 text-white/80 active:border-white/60">
                <svg
                  aria-hidden="true"
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                >
                  <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span className="text-center text-base font-semibold">
                  {captured.length > 0 ? 'Tirar mais uma' : 'Tirar foto'}
                </span>
                <span className="text-center text-[13px] text-white/70 sm:text-xs">Aponte para o produto</span>
              </div>
            </label>

            <label className="flex min-h-11 cursor-pointer items-center text-[15px] text-white/80 underline underline-offset-2 hover:text-white sm:min-h-0 sm:text-xs sm:text-white/60">
              <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={e => e.target.files && e.target.files.length > 0 && handleFiles(e.target.files)}
              />
              Escolher da galeria (várias de uma vez)
            </label>
          </div>
        )}
      </div>

      {captured.length > 0 && !busy && (
        <div className="shrink-0 p-4" onClick={e => e.stopPropagation()}>
          <button
            onClick={finish}
            className="bg-white w-full rounded-full py-3.5 text-[15px] font-bold text-black sm:text-sm"
          >
            Concluir · {captured.length} foto{captured.length > 1 ? 's' : ''}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
