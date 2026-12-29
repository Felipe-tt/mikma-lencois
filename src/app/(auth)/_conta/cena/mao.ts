import type { Molas } from './molas';

/** A mão no lençol: o pano cede embaixo do dedo ou do mouse. */
export function ouvirMao(pagina: HTMLElement, M: Molas, acorda: () => void, signal: AbortSignal) {
  const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const ouvir = { passive: true, signal };
  let preso = false;
  const vai = (e: PointerEvent, f: number) => {
    const r = pagina.getBoundingClientRect();
    M.dedo(e.clientX - r.left, e.clientY - r.top, f);
    acorda();
  };
  const pega = (e: PointerEvent) => {
    preso = true;
    vai(e, 1);
  };
  const mexe = (e: PointerEvent) => {
    if (preso || (mouse && e.pointerType === 'mouse')) vai(e, preso ? 1 : 0.5);
  };
  const solta = () => {
    preso = false;
    M.dedoF.alvo = 0;
    acorda();
  };
  pagina.addEventListener('pointerdown', pega, ouvir);
  pagina.addEventListener('pointermove', mexe, ouvir);
  pagina.addEventListener('pointerup', solta, ouvir);
  pagina.addEventListener('pointercancel', solta, ouvir);
  document.documentElement.addEventListener('pointerleave', solta, ouvir);
}
