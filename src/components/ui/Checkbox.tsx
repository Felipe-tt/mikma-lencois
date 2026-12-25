import type { InputHTMLAttributes } from 'react';

/**
 * Caixa de marcar no visual da loja (a do navegador destoava, sobretudo no
 * tema escuro). Continua um <input type="checkbox"> de verdade: teclado,
 * leitor de tela e <label> funcionam como antes.
 */
export function Checkbox({ className = '', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className={`relative inline-flex h-5 w-5 shrink-0 ${className}`}>
      <input
        type="checkbox"
        {...props}
        className="bg-paper peer h-5 w-5 cursor-pointer appearance-none rounded-md border-[1.5px] border-faint-l transition-colors checked:border-clay checked:bg-clay hover:border-mid focus-visible:ring-2 focus-visible:ring-clay/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
      />
      {/* Ao marcar, o check se desenha (200 ms) em vez de surgir pronto. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="pointer-events-none absolute inset-0 m-auto h-3.5 w-3.5 text-white opacity-0 transition-opacity peer-checked:opacity-100 peer-checked:[&_path]:[stroke-dashoffset:0]"
      >
        <path
          d="M3.5 8.5l3 3 6-7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="transition-[stroke-dashoffset] duration-200 ease-out [stroke-dasharray:14] [stroke-dashoffset:14] motion-reduce:transition-none"
        />
      </svg>
    </span>
  );
}
