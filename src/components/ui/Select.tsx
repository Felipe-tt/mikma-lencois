'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { IconChevronDown, IconCheck } from '@/components/ui/Icon';

interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  /** Classe do botão/trigger, por padrão usa o mesmo visual do .select nativo do site */
  triggerClassName?: string;
  /** id do botão/trigger — passa o id que o <label htmlFor> do Field espera, senão clicar no rótulo não foca o campo. */
  triggerId?: string;
  disabled?: boolean;
  name?: string;
  /** Nome lido pelo leitor de tela quando não há <label htmlFor> apontando pro triggerId. */
  ariaLabel?: string;
  /** Erro e dica do Field, para o leitor de tela. */
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  size?: 'sm' | 'md';
  /**
   * Lista na largura do maior rótulo (sem quebrar linha) e alinhada pela
   * direita do botão. Pra selects pequenos no canto direito, como o
   * "Ordenar", onde "Mais recentes" quebrava em duas linhas.
   */
  fitContentEnd?: boolean;
}

/**
 * Dropdown com estilo próprio do site (mesmos tokens de cor/borda dos inputs),
 * substituindo o <select> nativo do navegador, que não tem como ser
 * estilizado de forma consistente entre navegadores (a lista de opções em
 * si sempre usa o tema do SO/browser, ex: fundo azul do Chrome no Windows).
 *
 * Mantém o mesmo "shape" de API do onChange(value) pra ser um drop-in
 * replacement dos <select> espalhados pelo painel.
 */
export function Select({
  value,
  onChange,
  options,
  placeholder = 'Selecione',
  className = '',
  triggerClassName,
  triggerId,
  disabled,
  name,
  ariaLabel,
  fitContentEnd = false,
  size = 'md',
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  // Fecha e devolve o foco ao botão. Sem isso, escolher uma opção (que
  // desmonta a lista focada) largava o foco no <body>, e o próximo Tab
  // recomeçava do topo da página.
  function close() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  const selected = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    // Esc fecha só a lista. Na captura da janela e sem propagar: dentro de
    // um modal, o mesmo Esc também fechava o modal inteiro (useOverlay
    // escuta no document) e a pessoa perdia o que tinha preenchido.
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  // Ao abrir, o destaque começa na opção escolhida (ajuste no render).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const idx = options.findIndex(o => o.value === value);
      setActiveIndex(idx >= 0 ? idx : 0);
    }
  }

  // A lista recebe o foco ao abrir: as setas e o Enter são tratados nela
  // (handleListKeyDown). Antes o foco ficava no botão e, pelo teclado, a
  // lista abria mas nenhuma seta mudava a opção.
  useEffect(() => {
    if (open) listRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      const el = listRef.current?.children[activeIndex] as HTMLElement | undefined;
      el?.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  function handleTriggerKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      setOpen(true);
    }
  }

  function handleListKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => Math.min(options.length - 1, (i < 0 ? -1 : i) + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => Math.max(0, (i < 0 ? 1 : i) - 1));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setActiveIndex(e.key === 'Home' ? 0 : options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = options[activeIndex];
      if (opt && !opt.disabled) {
        onChange(opt.value);
        close();
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  // pointer-coarse: no dedo o campo pequeno chega a 44px de altura.
  const sizeClasses = size === 'sm' ? 'px-3 py-2.5 text-sm pointer-coarse:min-h-11' : 'px-4 py-3 text-sm';

  const defaultTrigger = `w-full ${sizeClasses} bg-white dark:bg-warm text-ink text-left
    border border-mist rounded-xl outline-none flex items-center justify-between gap-2
    focus:border-clay/60 focus:ring-2 focus:ring-clay/[0.12]
    hover:border-ink/20 transition-[border-color,box-shadow] duration-micro
    disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer`;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {name && <input type="hidden" name={name} value={value} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-listbox` : undefined}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        disabled={disabled}
        onClick={() => !disabled && setOpen(o => !o)}
        onKeyDown={handleTriggerKeyDown}
        className={triggerClassName ?? defaultTrigger}
      >
        <span className={selected ? '' : 'text-faint'}>{selected ? selected.label : placeholder}</span>
        <IconChevronDown
          size={11}
          strokeWidth={2}
          strokeLinecap="butt"
          strokeLinejoin="miter"
          className={`shrink-0 text-faint transition-transform duration-micro ease-standard ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={`${id}-listbox`}
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={activeIndex >= 0 && options[activeIndex] ? `${id}-opt-${activeIndex}` : undefined}
          onKeyDown={handleListKeyDown}
          className={`overlay-menu absolute z-50 mt-1 ${fitContentEnd ? 'right-0 w-max max-w-[calc(100vw-2rem)] min-w-full' : 'w-full'} bg-white border border-mist max-h-64
            overflow-auto rounded-xl p-1 shadow-lg focus:outline-none dark:bg-warm`}
        >
          {options.length === 0 && (
            <li className="rounded-lg px-3 py-2 text-sm text-faint italic select-none">Nenhuma opção</li>
          )}
          {options.map((opt, i) => {
            const isSelected = opt.value === value;
            const isActive = i === activeIndex;
            return (
              <li
                key={opt.value}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={opt.disabled || undefined}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.value);
                  close();
                }}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm select-none pointer-coarse:min-h-11
                  ${opt.disabled ? 'cursor-not-allowed opacity-40' : ''}
                  ${isActive ? 'bg-clay/10 text-ink' : 'text-ink'}
                  ${isSelected ? 'font-semibold' : ''}`}
              >
                <span className={fitContentEnd ? 'whitespace-nowrap' : undefined}>{opt.label}</span>
                {isSelected && (
                  <IconCheck
                    size={13}
                    strokeWidth={2.5}
                    strokeLinecap="butt"
                    strokeLinejoin="miter"
                    className="shrink-0 text-clay"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
