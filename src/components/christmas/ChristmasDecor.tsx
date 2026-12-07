/**
 * Enfeites do modo natalino, em SVG (sem imagem pra baixar). Todos são só
 * decoração: aria-hidden e sem clique. A animação para com
 * prefers-reduced-motion (ver .natal-* no globals.css).
 */

const BULB_COLORS = ['#E23B48', '#F4C24F', '#2FA866', '#7CC7FF', '#F07AB0'] as const;

/**
 * Fio de pisca-pisca pendurado embaixo do cabeçalho. O fio é uma curva
 * esticada na largura e cada lâmpada pisca no seu tempo. No celular metade
 * delas some (o fio continua).
 */
export function ChristmasLights() {
  // Cada lâmpada pendura no ponto mais baixo de um trecho do fio.
  const N = 24;
  const wire = `M0 1 ${Array.from({ length: N }, (_, i) => `Q${i * 10 + 5} 11 ${(i + 1) * 10} 1`).join(' ')}`;
  return (
    <div aria-hidden="true" className="natal-lights pointer-events-none absolute inset-x-0 top-full h-[24px] overflow-hidden">
      <svg className="absolute inset-x-0 top-0 h-[12px] w-full" viewBox={`0 0 ${N * 10} 12`} preserveAspectRatio="none">
        <path d={wire} fill="none" stroke="#3B4A3F" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      {Array.from({ length: N }, (_, i) => (
        <span
          key={i}
          className={`natal-bulb absolute top-[4px] block -translate-x-1/2 ${i % 2 ? 'max-sm:hidden' : ''}`}
          style={{
            left: `${((i + 0.5) / N) * 100}%`,
            '--bulb': BULB_COLORS[i % BULB_COLORS.length],
            animationDelay: `${((i * 0.37) % 2.4).toFixed(2)}s`,
          } as React.CSSProperties}
        >
          <svg viewBox="0 0 10 16" className="h-[15px] w-[9px]">
            <rect x="3" y="0" width="4" height="4" rx="1" fill="#2F3A33" />
            <path d="M5 3.5c3 0 4.5 3.2 4.5 6.3S7.6 15.5 5 15.5.5 12.9.5 9.8 2 3.5 5 3.5z" fill="var(--bulb)" />
            <ellipse cx="3.6" cy="8" rx="1.1" ry="2" fill="#fff" opacity=".55" />
          </svg>
        </span>
      ))}
    </div>
  );
}

/** Gorro do Papai Noel, posto em cima da estrela do "i" do logo. */
export function SantaHat({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 52" className={`natal-hat pointer-events-none absolute ${className}`}>
      <defs>
        <linearGradient id="natal-hat-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#E0403F" />
          <stop offset="1" stopColor="#A81E2A" />
        </linearGradient>
      </defs>
      <path d="M8 38C10 20 22 6 38 5c9-.5 16 5 19 13-5-3-10-3-13 1-3 4-2 12 0 19z" fill="url(#natal-hat-red)" />
      <path d="M40 9c6 0 11 3 14 8" fill="none" stroke="#FFFFFF" strokeOpacity=".25" strokeWidth="2" strokeLinecap="round" />
      <rect x="2" y="34" width="48" height="13" rx="6.5" fill="#FBFAF8" />
      <rect x="2" y="34" width="48" height="13" rx="6.5" fill="none" stroke="#D9D4CC" strokeWidth="1" />
      <circle cx="56.5" cy="21" r="6.5" fill="#FBFAF8" stroke="#D9D4CC" strokeWidth="1" />
    </svg>
  );
}

/** Raminho de azevinho para títulos e para o rodapé. */
export function HollySprig({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 28" className={className}>
      <path d="M19 15C14 4 5 3 1 8c3 0 4 2 3 4 3-1 5 1 4 3 3-1 5 1 5 3 2-2 4-2 6-3z" fill="#2E7D4F" />
      <path d="M21 15c5-11 14-12 18-7-3 0-4 2-3 4-3-1-5 1-4 3-3-1-5 1-5 3-2-2-4-2-6-3z" fill="#246B42" />
      <path d="M20 15 8 9M20 15l12-6" stroke="#1B5233" strokeWidth=".8" fill="none" />
      <circle cx="17" cy="18" r="3.4" fill="#D42A3A" />
      <circle cx="23" cy="18.5" r="3.4" fill="#C21F30" />
      <circle cx="20" cy="22.5" r="3.4" fill="#E0394A" />
      <circle cx="16" cy="17" r="1" fill="#fff" opacity=".6" />
      <circle cx="19" cy="21.5" r="1" fill="#fff" opacity=".6" />
    </svg>
  );
}

/**
 * Neve acumulada na borda de cima de uma faixa escura (rodapé, chamada
 * final): branco no alto, com a beirada em ondas de tamanhos diferentes
 * caindo sobre a faixa.
 */
const DRIFT_DEPTHS = [14, 22, 11, 26, 16, 9, 24, 13, 19, 28, 12, 20, 10, 23, 15, 25];
const DRIFT_EDGE = DRIFT_DEPTHS.map((d, i) => {
  const w = 1200 / DRIFT_DEPTHS.length;
  return `Q${(i + 0.5) * w} ${10 + d} ${(i + 1) * w} 10`;
}).join(' ');

export function SnowDrift({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 1200 40" preserveAspectRatio="none" className={`pointer-events-none block h-[22px] w-full sm:h-[34px] ${className}`}>
      <path d={`M0 0V10 ${DRIFT_EDGE} V0z`} fill="#FBFAF8" />
      <path d={`M0 10 ${DRIFT_EDGE}`} fill="none" stroke="#D5DEEA" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
