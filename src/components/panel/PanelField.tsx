'use client';

import { useId } from 'react';

/**
 * Rótulo + campo do painel, com letra de ler no celular sem óculos. O Field
 * comum (components/ui/Field) usa rótulo e dica de 11px, pequenos demais
 * para quem cria um cupom pelo celular. Mesma ligação de rótulo, dica e erro.
 */
export function PanelField({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: (props: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean;
    required?: boolean;
  }) => React.ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[13px]">
        {label}
        {required && (
          <span className="ml-0.5 text-clay" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, required })}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-[14px] leading-snug text-mid sm:text-[12px]">
          {hint}
        </p>
      )}
      {error && (
        <p
          id={errorId}
          className="mt-1 text-[14px] leading-snug text-red-700 motion-safe:animate-fade-in sm:text-[12px]"
        >
          {error}
        </p>
      )}
    </div>
  );
}
