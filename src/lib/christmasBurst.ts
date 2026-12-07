/**
 * Rajada de neve do modo natalino, separada do componente da neve para
 * quem só dispara (botão de comprar, banner) não carregar o canvas.
 */

export const SNOW_BURST_EVENT = 'mikma:neve-rajada';

/** Solta uma rajada de neve a partir de um ponto da tela. */
export function snowBurst(x: number, y: number) {
  window.dispatchEvent(new CustomEvent(SNOW_BURST_EVENT, { detail: { x, y } }));
}

/**
 * Rajada a partir do botão que acabou de ser tocado, só com o modo Natal
 * ligado (layout da loja com data-natal). Sem botão em foco, não faz nada.
 */
export function snowBurstFromButton() {
  if (typeof document === 'undefined' || !document.querySelector('[data-natal]')) return;
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el.tagName !== 'BUTTON') return;
  const r = el.getBoundingClientRect();
  snowBurst(r.left + r.width / 2, r.top + r.height / 2);
}
