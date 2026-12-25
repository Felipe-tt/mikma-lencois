/**
 * Diz se o celular está girando rápido (giroscópio): nessa hora o quadro
 * sai borrado e não vale gastar as janelas caras nele. Fica "mexendo" até
 * 150 ms depois de parar, o tempo da câmera estabilizar.
 */
const LIMIT_DEG_S = 70;
const HOLD_MS = 150;

export function watchMotion(): { movendo(): boolean; parar(): void } {
  let until = 0;
  const onMotion = (e: DeviceMotionEvent) => {
    const r = e.rotationRate;
    if (!r) return;
    const v = Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0);
    if (v > LIMIT_DEG_S) until = e.timeStamp + HOLD_MS;
  };
  if (typeof window !== 'undefined' && 'DeviceMotionEvent' in window) window.addEventListener('devicemotion', onMotion);
  return {
    movendo: () => performance.now() < until,
    parar: () => window.removeEventListener('devicemotion', onMotion),
  };
}
