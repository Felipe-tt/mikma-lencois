'use client';

import { useId, useState } from 'react';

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
  optional,
  id: fixedId,
  variant = 'painel',
  extra,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** "opcional" ao lado do rótulo (só na loja). */
  optional?: boolean;
  /** Id fixo, quando a tela procura o campo por ele (o checkout rola até o erro). */
  id?: string;
  /** `loja`: rótulo e erro do checkout (erro que abre e fecha a linha). */
  variant?: 'painel' | 'loja';
  /** Depois do erro: sugestão de e-mail, aviso do CEP etc. */
  extra?: React.ReactNode;
  children: (props: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean;
    required?: boolean;
  }) => React.ReactNode;
}) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-${variant === 'loja' ? 'err' : 'error'}` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const fieldProps = {
    id,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
    required,
  };

  if (variant === 'loja') {
    return (
      <div>
        <label htmlFor={id} className="mb-1.5 block text-xs font-semibold tracking-[0.03em] text-mid">
          {label}
          {optional && <span className="ml-1.5 font-normal text-faint">opcional</span>}
        </label>
        {children(fieldProps)}
        <FieldError id={`${id}-err`} msg={error} />
        {extra}
      </div>
    );
  }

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
      {children(fieldProps)}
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

/**
 * Erro do campo na loja: abre e fecha a linha em 160 ms. Antes ele sumia de
 * estalo no instante em que o campo ficava certo (ainda digitando) e tudo
 * abaixo subia de uma vez, debaixo do dedo. A mensagem fica até a linha fechar.
 */
export function FieldError({ msg, id }: { msg?: string; id?: string }) {
  const [last, setLast] = useState(msg);
  if (msg && msg !== last) setLast(msg);
  return (
    <div
      aria-hidden={!msg || undefined}
      className={`grid transition-[grid-template-rows,opacity] duration-160 ease-(--ease-standard) motion-reduce:transition-none ${msg ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
    >
      <div className="min-h-0 overflow-hidden">
        <p id={msg ? id : undefined} className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-red-600">
          <svg aria-hidden="true" width="10" height="10" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
              clipRule="evenodd"
            />
          </svg>
          {last}
        </p>
      </div>
    </div>
  );
}
