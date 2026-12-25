/**
 * Enfeites do Modo Natal, desenhados à mão em SVG (sem imagem para baixar).
 * São só decoração: aria-hidden, sem clique. O CSS fica no bloco .natal-*
 * do globals.css.
 *
 * Ideia: em vez do pisca-pisca colorido de todo site, coisa de fábrica de
 * lençol. Uma linha de costura frouxa embaixo do cabeçalho com poucas
 * luzinhas brancas quentes, e pontos-cruz bordados (pinheiro, floco).
 */

/**
 * Como as luzes se comportam depois de acender:
 * - 'fixa': acendem uma vez, da esquerda para a direita, e ficam paradas
 *   (só esquentam um pouco com o mouse no cabeçalho);
 * - 'respira': depois de acender, cada uma respira devagar e fora de
 *   compasso com as outras. Nunca apaga, nunca pisca.
 */
const LUZES: 'fixa' | 'respira' = 'fixa';

/**
 * Fundo de cada trecho da linha (0 a 1), um diferente do outro: linha
 * pendurada à mão não cai igual em todo vão.
 */
const CELULAR = [0.75, 1, 0.82, 0.95, 0.78];
const COMPUTADOR = [0.78, 1, 0.86, 0.74, 0.96, 0.82, 1, 0.76, 0.9];

function Linha({ vaos, className }: { vaos: number[]; className: string }) {
  const n = vaos.length;
  // viewBox de 100 por vão e 12 de altura; o fundo de cada vão é onde a luz fica.
  const d = `M0 0 ${vaos.map((f, i) => `Q${i * 100 + 50} ${(f * 2 * 12).toFixed(1)} ${(i + 1) * 100} 0`).join(' ')}`;
  return (
    <div className={`absolute inset-0 ${className}`}>
      <svg
        className="absolute inset-x-0 top-0 h-[12px] w-full overflow-visible"
        viewBox={`0 0 ${n * 100} 12`}
        preserveAspectRatio="none"
      >
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      {vaos.map((f, i) => (
        <span
          key={i}
          className="natal-luz"
          style={
            {
              left: `${((i + 0.5) / n) * 100}%`,
              // A curva Q passa no meio do vão a metade da altura do ponto de controle.
              top: `${(f * 12).toFixed(1)}px`,
              '--i': i,
              // Respiração: cada luz no seu tempo, sem nunca coincidir.
              '--r': `${(6.2 + ((i * 1.7) % 3.1)).toFixed(1)}s`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Linha com luzinhas pendurada embaixo do cabeçalho (5 no celular, 9 no computador). */
export function LinhaDeLuzes() {
  return (
    <div
      aria-hidden="true"
      data-luzes={LUZES}
      className="natal-linha pointer-events-none absolute inset-x-0 top-full h-[20px]"
    >
      <Linha vaos={CELULAR} className="sm:hidden" />
      <Linha vaos={COMPUTADOR} className="max-sm:hidden" />
    </div>
  );
}

/**
 * Desenhos em ponto-cruz: cada "x" é um ponto na grade, como no bordado
 * de enxoval. Linha a linha, X é ponto e . é tecido.
 */
const DESENHOS = {
  pinheiro: ['...x...', '..xxx..', '.xxxxx.', '..xxx..', '.xxxxx.', 'xxxxxxx', '...x...'],
  floco: ['..x..', '.x.x.', 'x.x.x', '.x.x.', '..x..'],
} as const;

export function PontoCruz({ desenho, className = '' }: { desenho: keyof typeof DESENHOS; className?: string }) {
  const linhas = DESENHOS[desenho];
  const w = linhas[0].length * 4;
  const h = linhas.length * 4;
  const d = linhas
    .flatMap((l, y) =>
      [...l].flatMap((c, x) => {
        if (c !== 'x') return [];
        const a = x * 4 + 0.9,
          b = y * 4 + 0.9,
          e = 2.2;
        return [`M${a} ${b}l${e} ${e}M${a + e} ${b}l${-e} ${e}`];
      }),
    )
    .join('');
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} className={className}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}

// Borda de neve acumulada: cada vão cai numa profundidade diferente, como
// neve que escorregou de um beiral. Mais baixa que a antiga (só um lábio).
const NEVE_FUNDOS = [9, 15, 7, 18, 11, 6, 16, 9, 13, 19, 8, 14, 7, 16, 10, 17];
const NEVE_BORDA = NEVE_FUNDOS.map((d, i) => {
  const w = 1200 / NEVE_FUNDOS.length;
  return `Q${(i + 0.5) * w} ${8 + d} ${(i + 1) * w} 8`;
}).join(' ');

/** Neve acumulada pendurada na borda de cima de uma seção. Estática. */
export function NeveAcumulada({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1200 30"
      preserveAspectRatio="none"
      className={`natal-neve-acumulada pointer-events-none absolute inset-x-0 top-0 block h-[14px] w-full sm:h-[22px] ${className}`}
    >
      <path d={`M0 0V8 ${NEVE_BORDA} V0z`} fill="#FBFAF8" />
      <path
        d={`M0 8 ${NEVE_BORDA}`}
        fill="none"
        stroke="#D5DEEA"
        strokeOpacity=".7"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
