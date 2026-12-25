import type { FrameSource } from './motor';

/** Quadros direto do <video>, contados pelo requestVideoFrameCallback. */
export function videoSource(video: HTMLVideoElement): FrameSource & { parar(): void } {
  let n = 0;
  let stopped = false;
  let wake: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rvfc = (
    video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }
  ).requestVideoFrameCallback?.bind(video);
  const isNew = () => {
    if (stopped) return;
    n++;
    const a = wake;
    wake = [];
    for (const f of a) f();
    if (rvfc) rvfc(isNew);
    else timer = setTimeout(isNew, 33);
  };
  isNew();
  return {
    atual: () =>
      video.readyState >= 2 && video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight, n } : null,
    esperar: () =>
      new Promise<void>(r => {
        if (stopped) r();
        else wake.push(r);
      }),
    segurar: () => () => undefined,
    parar() {
      stopped = true;
      clearTimeout(timer);
      for (const f of wake) f();
      wake = [];
    },
  };
}
