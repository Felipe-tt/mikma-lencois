/**
 * Diz se o celular está girando rápido (giroscópio): nessa hora o quadro
 * sai borrado e não vale gastar as janelas caras nele. Fica "mexendo" até
 * 150 ms depois de parar, o tempo da câmera estabilizar.
 */
const LIMITE_GRAUS_S = 70;
const SEGURA_MS = 150;

export function vigiarMovimento(): { movendo(): boolean; parar(): void } {
  let ate = 0;
  const aoMexer = (e: DeviceMotionEvent) => {
    const r = e.rotationRate;
    if (!r) return;
    const v = Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0);
    if (v > LIMITE_GRAUS_S) ate = e.timeStamp + SEGURA_MS;
  };
  if (typeof window !== 'undefined' && 'DeviceMotionEvent' in window) window.addEventListener('devicemotion', aoMexer);
  return {
    movendo: () => performance.now() < ate,
    parar: () => window.removeEventListener('devicemotion', aoMexer),
  };
}
