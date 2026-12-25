const buttonBase =
  'inline-flex h-14 items-center justify-center gap-2 rounded-full px-6 text-[16px] font-semibold transition-[background-color,color,opacity,scale] active:scale-[.98] disabled:opacity-50 disabled:active:scale-100';
export const primaryButton = `${buttonBase} bg-ink text-paper shadow-[0_8px_20px_-10px_rgb(0_0_0/0.6)] hover:bg-ink/85`;
export const secondaryButton = `${buttonBase} border border-mist bg-paper text-ink hover:bg-warm`;
export const boxClass = 'rounded-2xl border border-mist bg-paper p-4 sm:p-5';
/** Título de cada passo: frase curta, grande, sem caixa alta. */
export const stepTitle = 'text-[17px] leading-tight font-semibold text-ink';
