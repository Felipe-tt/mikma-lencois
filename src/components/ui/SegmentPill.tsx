import { cn } from '@/lib/utils/cn';

/**
 * Fundo da opção escolhida num seletor de partes iguais (abas em grade,
 * pílulas). Antes cada botão acendia o próprio fundo e o anterior apagava
 * no mesmo quadro; agora o fundo desliza de uma opção para a outra, e a
 * pessoa vê de onde saiu e onde parou. Só translate; com "menos movimento"
 * ele só troca de lugar.
 *
 * O pai precisa de `relative`; `inset` é o padding dele e `gap` o espaço
 * entre as opções (em px). Os botões ficam com `relative` por cima.
 */
export function SegmentPill({
  index,
  count,
  inset,
  gap = 0,
  className,
}: {
  index: number;
  count: number;
  inset: number;
  gap?: number;
  className?: string;
}) {
  if (index < 0) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute transition-[translate] duration-250 ease-(--ease-enter) motion-reduce:transition-none',
        className,
      )}
      style={{
        top: inset,
        bottom: inset,
        left: inset,
        width: `calc((100% - ${inset * 2 + (count - 1) * gap}px) / ${count})`,
        translate: `calc(${index} * (100% + ${gap}px)) 0`,
      }}
    />
  );
}
