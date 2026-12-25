'use client';
import type { Dispatch, SetStateAction } from 'react';

import { IconArrowRight } from '@/components/ui/Icon';

import { stepBelow } from './device';

// Controles do leitor de etiquetas (LabelScanner.tsx): foco, zoom, luz e o
// campo para digitar o código.

interface FocusRestore {
  current: ReturnType<typeof setTimeout> | undefined;
}

/** Foca a câmera num ponto (fração do vídeo) e, 2,5 s depois, volta ao foco contínuo. */
export function focusCamera(t: MediaStreamTrack, p: { x: number; y: number }, restore: FocusRestore) {
  const caps = (t.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  const mode = caps.focusMode?.includes('single-shot')
    ? 'single-shot'
    : caps.focusMode?.includes('continuous')
      ? 'continuous'
      : undefined;
  t.applyConstraints({
    advanced: [{ pointsOfInterest: [p], ...(mode ? { focusMode: mode } : {}) } as MediaTrackConstraintSet],
  }).catch(() => undefined);
  if (mode === 'single-shot' && caps.focusMode?.includes('continuous')) {
    clearTimeout(restore.current);
    restore.current = setTimeout(() => {
      t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
    }, 2500);
  }
}

function zoomFactor(z: { min: number; atual: number }) {
  return `${(z.atual / z.min).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×`;
}

/**
 * A política de câmera vale para a página aberta primeiro: quem chegou ao
 * painel navegando pela loja precisa recarregar uma vez. 'reload' pede
 * esse recarregamento; 'blocked' quando nem recarregando liberou.
 */
export function cameraPolicy(): 'reload' | 'blocked' | null {
  const fp = (document as Document & { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
  if (fp?.allowsFeature('camera')) {
    try {
      sessionStorage.removeItem('leitor-recarregou');
    } catch {
      /* ok */
    }
  }
  if (fp && !fp.allowsFeature('camera')) {
    // Uma vez só: se nem recarregando liberar, mostra o aviso.
    let reloaded = false;
    try {
      reloaded = sessionStorage.getItem('leitor-recarregou') === '1';
      sessionStorage.setItem('leitor-recarregou', '1');
    } catch {
      reloaded = true;
    }
    return reloaded ? 'blocked' : 'reload';
  }
  return null;
}

interface Res {
  w: number;
  h: number;
}

/** Resolução e ritmo da faixa de vídeo conforme o leitor e o foco contínuo. */
export async function tuneTrack(t: MediaStreamTrack, nativo: boolean, hasNative: boolean, res: Res, resJsqr: Res) {
  if (!nativo) {
    // Tinha o BarcodeDetector mas sem QR: o jsQR fica com a imagem menor.
    if (hasNative) {
      await t
        .applyConstraints({ width: { ideal: resJsqr.w }, height: { ideal: resJsqr.h }, frameRate: { ideal: 30 } })
        .catch(() => undefined);
    }
  } else {
    // Pouca luz: a câmera alonga a exposição e cai para 15 quadros por
    // segundo. Pedir no mínimo 24 deixa o vídeo fluido (a lanterna e a
    // compensação de exposição cuidam do resto).
    await t
      .applyConstraints({ width: { ideal: res.w }, height: { ideal: res.h }, frameRate: { min: 24, ideal: 30 } })
      .catch(() => undefined);
  }
  const caps = trackCaps(t);
  // Foco contínuo: etiqueta pequena perto da lente fica nítida.
  if (caps.focusMode?.includes('continuous')) {
    t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
  }
}

/** O que a câmera aceita: lanterna, modos de foco e zoom. */
export function trackCaps(t: MediaStreamTrack) {
  return (t.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
    torch?: boolean;
    focusMode?: string[];
    zoom?: { min: number; max: number; step?: number };
  };
}

/** Leitura lenta demais para este celular: a câmera desce um degrau. */
export function stepDownCamera(t: MediaStreamTrack, v: HTMLVideoElement) {
  const st = t.getSettings?.() ?? {};
  const d = stepBelow(st.width ?? v.videoWidth, st.height ?? v.videoHeight);
  if (d) {
    t.applyConstraints({
      width: { ideal: d.w },
      height: { ideal: d.h },
      frameRate: { min: 24, ideal: 30 },
    }).catch(() => undefined);
  }
}

/** Próximo nível do botão de zoom: 1x, 2x, 3x (o que a câmera alcança) e volta. */
export function nextZoomStep(zoom: { min: number; max: number; atual: number }): number {
  const steps = [1, 2, 3].map(f => zoom.min * f).filter(z => z <= zoom.max + 0.01);
  const i = steps.findIndex(z => z > zoom.atual + 0.05);
  return i === -1 ? steps[0] : steps[i];
}

/** Zoom da câmera (toque troca o nível); sobe quando há o botão da luz. */
export function ZoomButton({
  zoom,
  raised,
  onNext,
}: {
  zoom: { min: number; atual: number };
  raised: boolean;
  onNext: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onNext}
      aria-label={`Zoom da câmera: ${zoomFactor(zoom)}. Toque para mudar, ou abra dois dedos na imagem.`}
      className={`tabular-nums absolute right-3 flex h-12 min-w-12 items-center justify-center rounded-full bg-black/50 px-3 text-[15px] font-semibold text-white backdrop-blur-sm sm:text-[14px] ${raised ? 'bottom-[4.25rem]' : 'bottom-3'}`}
    >
      {zoomFactor(zoom)}
    </button>
  );
}

/** Botão da lanterna, no canto da imagem. */
export function TorchButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      aria-label={on ? 'Apagar a luz' : 'Acender a luz'}
      className={`absolute right-3 bottom-3 flex h-12 items-center justify-center gap-1.5 rounded-full px-4 text-[15px] font-semibold backdrop-blur-sm transition-colors sm:text-[14px] ${on ? 'bg-white text-ink' : 'bg-black/50 text-white'}`}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z" />
        <line x1="6" y1="6" x2="18" y2="6" />
        <line x1="12" y1="12" x2="12" y2="12" />
      </svg>
      <span aria-hidden="true">Luz</span>
    </button>
  );
}

/** Campo para digitar o código quando a câmera não lê. */
export function TypedCodeForm({
  typed,
  setTyped,
  typing,
  onSubmit,
}: {
  typed: string;
  setTyped: Dispatch<SetStateAction<string>>;
  typing: boolean;
  onSubmit: () => void;
}) {
  return (
    <form
      className="flex gap-2"
      onSubmit={e => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <input
        value={typed}
        onChange={e => setTyped(e.target.value)}
        placeholder="Código da etiqueta"
        autoFocus={typing}
        aria-label="Código da etiqueta"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        className="border border-mist bg-paper h-14 min-w-0 flex-1 rounded-2xl px-4 font-mono !text-[18px] tracking-wider text-ink uppercase placeholder:font-sans placeholder:text-[15.5px] placeholder:tracking-normal placeholder:text-faint placeholder:normal-case focus:border-ink focus:outline-none"
      />
      {/* Com texto, não só a seta: sozinha, a seta não dizia o que fazia. */}
      <button
        type="submit"
        className="flex h-14 shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-ink px-4 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.97]"
      >
        Confirmar
        <IconArrowRight size={18} />
      </button>
    </form>
  );
}
