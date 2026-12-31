/** Linha que saiu da aba: some devagar em vez de sumir de uma vez. */
export function animateRowExit(el: HTMLDivElement | null, onEnd: () => void) {
  if (!el || el.dataset.saindo) return;
  el.dataset.saindo = '1';
  if (typeof el.animate !== 'function') {
    onEnd();
    return;
  }
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.animate(
    reducedMotion
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { opacity: 1, transform: 'none' },
          { opacity: 0, transform: 'scale(0.97)' },
        ],
    { duration: reducedMotion ? 120 : 180, easing: 'ease-in', fill: 'forwards' },
  ).finished.then(onEnd, onEnd);
}
