import type { RefObject } from 'react';

import type { Scanner } from './detector';
import type { Scene } from './scene';

interface DebugRefs {
  video: RefObject<HTMLVideoElement | null>;
  track: RefObject<MediaStreamTrack | null>;
  scene: RefObject<Scene | null>;
  scanner: RefObject<Scanner | null>;
}

/**
 * Modo debug do leitor (?leitor=debug): números da câmera, da tela e do
 * leitor a cada segundo. Devolve quem para.
 */
export function startDebugOverlay(refs: DebugRefs, setDiag: (text: string) => void): () => void {
  // Quadros que o <video> mostra por segundo: diz se o lento é a câmera ou a tela.
  let videoFrames = 0,
    rv = 0,
    vivo = true;
  const countFrames = () => {
    const v = refs.video.current as
      (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
    if (!vivo || !v?.requestVideoFrameCallback) return;
    rv = v.requestVideoFrameCallback(() => {
      videoFrames++;
      countFrames();
    });
  };
  countFrames();
  let t0 = performance.now();
  const id = setInterval(() => {
    const now = performance.now();
    const cam = (videoFrames * 1000) / (now - t0);
    videoFrames = 0;
    t0 = now;
    if (!rv) countFrames();
    const tr = refs.track.current;
    const cp = tr?.getCapabilities?.();
    const fr = tr?.getSettings?.().frameRate;
    const fps = `câmera ${cam.toFixed(0)} fps (pede ${fr ? fr.toFixed(0) : '?'}) · tela ${(refs.scene.current?.fps ?? 0).toFixed(0)} fps\nmáx ${cp?.width?.max ?? '?'}x${cp?.height?.max ?? '?'}`;
    const e = refs.scanner.current?.estatistica();
    if (!e) {
      setDiag(`${refs.scanner.current ? 'leitor no worker do jsQR' : 'abrindo…'}\n${fps}`);
      return;
    }
    const where = Object.entries(e.janelas)
      .map(([k, n]) => `${k} ${n}`)
      .join(' · ');
    setDiag(
      `${fps}\n${e.porSegundo.toFixed(0)}/s · ${e.mediaMs.toFixed(0)} ms · ${e.leitores} leitores\nvídeo ${e.video} · inteiro ${e.inteiro}${e.movendo ? ' · mexendo' : ''}\nfocos ${e.focos} · nitidez ${(e.nitidez * 100).toFixed(0)}\n${where}`,
    );
  }, 1000);
  return () => {
    vivo = false;
    clearInterval(id);
  };
}
