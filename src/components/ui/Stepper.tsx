'use client';
import { onlyDigits } from '@/lib/shared/masks';

/**
 * Quantidade com botões grandes de − e +, e o número no meio para quem
 * prefere digitar. Feito para o dedo no celular: cada botão tem 48px.
 */
export function Stepper({
  id,
  labelledBy,
  value,
  min = 0,
  max = 9999,
  onChange,
}: {
  id?: string;
  labelledBy?: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
}) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  // Contorno de foco para dentro: o grupo tem overflow-hidden e cortava o
  // anel de fora dos botões das pontas (quem usa teclado não via o foco).
  const btn =
    'w-12 h-12 flex items-center justify-center text-[22px] leading-none text-ink disabled:text-faint/50 hover:bg-warm/60 active:bg-warm transition-colors duration-micro active:duration-press focus-visible:-outline-offset-2';
  return (
    <div
      className="border border-mist bg-paper inline-flex items-stretch overflow-hidden rounded-xl"
      role="group"
      aria-labelledby={labelledBy}
    >
      <button
        type="button"
        className={btn}
        onClick={() => onChange(clamp(value - 1))}
        disabled={value <= min}
        aria-label="Diminuir"
      >
        −
      </button>
      <input
        id={id}
        aria-labelledby={labelledBy}
        value={String(value)}
        inputMode="numeric"
        onFocus={e => e.target.select()}
        onChange={e => {
          const digits = onlyDigits(e.target.value);
          onChange(clamp(digits === '' ? min : parseInt(digits, 10)));
        }}
        className="border-mist w-16 border-x bg-transparent text-center text-[17px] font-semibold text-ink transition-colors duration-micro focus:bg-warm/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-clay focus-visible:ring-inset"
      />
      <button
        type="button"
        className={btn}
        onClick={() => onChange(clamp(value + 1))}
        disabled={value >= max}
        aria-label="Aumentar"
      >
        +
      </button>
    </div>
  );
}
