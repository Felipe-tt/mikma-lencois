'use client';

import { useId } from 'react';

/**
 * Rótulo + campo com associação de verdade.
 *
 * O painel tinha os rótulos como <label> soltos, irmãos do <input>, sem
 * htmlFor/id ligando os dois. Visualmente parecia certo, mas clicar no
 * texto do rótulo não focava o campo (comportamento que todo mundo
 * espera de formulário) e leitor de tela lia o campo como "campo de
 * texto, em branco", sem dizer do que se tratava.
 *
 * useId gera um id estável entre servidor e cliente, então não quebra a
 * hidratação do Next.
 *
 * `hint` fica ligado por aria-describedby: é lido depois do rótulo, em
 * vez de virar texto solto que o leitor de tela ignora. `error` usa
 * aria-invalid e é anunciado assim que aparece.
 */
export function Field({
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
      <label htmlFor={id} className="mb-1.5 block text-[11px] font-semibold text-mid">
        {label}
        {required && (
          <span className="ml-0.5 text-clay" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        required,
      })}
      {hint && !error && (
        <p id={hintId} className="mt-1 text-[11px] leading-relaxed text-faint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-[11px] leading-relaxed text-red-600 motion-safe:animate-fade-in">
          {error}
        </p>
      )}
    </div>
  );
}
