/**
 * Neve do banner de Natal da home: poucos fiapos de algodão e pontinhos em
 * ponto-cruz descendo devagar atrás do texto. Cada um aparece, desce um
 * pouco e some (pousa); depois de uns 12 segundos não neva mais na visita.
 *
 * Sem JavaScript: são poucos elementos com animação CSS de transform e
 * opacity, que o navegador roda fora da linha principal (não pesa no toque
 * nem no carregamento) e para sozinho com a aba escondida. Uma primeira
 * versão em canvas quadruplicava o uso de processador da home num celular
 * lento. Quem pede menos movimento não vê neve (CSS .natal-neve).
 */

/** Intensidade: 'leve' é a escolhida; 'media' fica para comparar. */
const INTENSITY: 'leve' | 'media' = 'leve';
const FLAKE_COUNTS = { leve: { celular: 7, computador: 12 }, media: { celular: 10, computador: 18 } }[INTENSITY];

/**
 * Posições escolhidas à mão (o mesmo desenho no servidor e no navegador).
 * x e y em % do banner; tam em px; a: opacidade; dur e atraso em s (todos descem 110 px: quem dura mais vai mais devagar);
 * ponto: x de ponto-cruz em vez de fiapo.
 * Os primeiros (os que o celular mostra) ficam espalhados pelas bordas.
 */
const FLAKES = [
  { x: 8, y: 14, tam: 3, a: 0.55, dur: 9.5, atraso: 0.6 },
  { x: 91, y: 22, tam: 4, a: 0.5, dur: 10, atraso: 1.4, ponto: true },
  { x: 22, y: 58, tam: 2.5, a: 0.5, dur: 8.5, atraso: 2.1 },
  { x: 76, y: 64, tam: 3, a: 0.45, dur: 9, atraso: 0.9 },
  { x: 54, y: 8, tam: 2.5, a: 0.45, dur: 8, atraso: 2.6 },
  { x: 35, y: 30, tam: 4, a: 0.42, dur: 9.5, atraso: 1.8, ponto: true },
  { x: 66, y: 40, tam: 2.5, a: 0.5, dur: 10, atraso: 0.3 },
  { x: 4, y: 72, tam: 3.5, a: 0.45, dur: 9, atraso: 2.9, ponto: true },
  { x: 96, y: 52, tam: 2.5, a: 0.5, dur: 8.5, atraso: 1.1 },
  { x: 15, y: 36, tam: 2, a: 0.5, dur: 9, atraso: 3.3 },
  { x: 84, y: 10, tam: 3, a: 0.45, dur: 10, atraso: 2.4 },
  { x: 45, y: 78, tam: 2.5, a: 0.4, dur: 8, atraso: 1.6 },
  { x: 28, y: 6, tam: 3.5, a: 0.42, dur: 9.5, atraso: 3.6, ponto: true },
  { x: 72, y: 24, tam: 2, a: 0.5, dur: 9, atraso: 3.9 },
  { x: 60, y: 70, tam: 3, a: 0.4, dur: 8.5, atraso: 4.2 },
  { x: 11, y: 50, tam: 2.5, a: 0.45, dur: 10, atraso: 4.5 },
  { x: 88, y: 76, tam: 3.5, a: 0.4, dur: 9, atraso: 4.8, ponto: true },
  { x: 40, y: 18, tam: 2, a: 0.45, dur: 9.5, atraso: 5.1 },
];

export function BannerSnow() {
  return (
    <div aria-hidden="true" className="natal-neve pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {FLAKES.slice(0, FLAKE_COUNTS.computador).map((f, i) => (
        <span
          key={i}
          className={i >= FLAKE_COUNTS.celular ? 'max-sm:hidden' : undefined}
          style={
            {
              left: `${f.x}%`,
              top: `${f.y}%`,
              '--dur': `${f.dur}s`,
              '--atraso': `${f.atraso}s`,
            } as React.CSSProperties
          }
        >
          {f.ponto ? (
            <svg viewBox="0 0 4 4" width={f.tam} height={f.tam} opacity={f.a}>
              <path d="M.6.6l2.8 2.8M3.4.6.6 3.4" stroke="currentColor" strokeWidth=".9" strokeLinecap="round" />
            </svg>
          ) : (
            <i style={{ width: f.tam, height: f.tam, opacity: f.a }} />
          )}
        </span>
      ))}
    </div>
  );
}
