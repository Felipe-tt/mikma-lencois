import { IconCheckDraw } from '@/components/ui/Icon';
import { maskInput } from '@/lib/shared/maskInput';

// ── Campo do checkout ─────────────────────────────────────────────────────────
export function Input({
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  value,
  onChange,
  onBlur,
  placeholder,
  type = 'text',
  inputMode,
  maxLength,
  required,
  hasError,
  disabled,
  readOnly,
  autoComplete,
  isValid,
  autoCapitalize,
  spellCheck,
  enterKeyHint = 'next',
  mask,
}: {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  required?: boolean;
  hasError?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
  /** Quando o campo está de fato certo (CPF com dígitos válidos etc.). Sem
   *  isso o ✓ verde aparecia pra qualquer coisa digitada, até "123". */
  isValid?: boolean;
  autoCapitalize?: string;
  spellCheck?: boolean;
  /** Rótulo do Enter no teclado do celular. O Enter leva ao próximo campo
   *  da etapa (e, no último, avança), ver onFieldEnter. */
  enterKeyHint?: React.InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  /** Máscara (CPF, celular, CEP): aplicada sem o cursor pular para o fim. */
  mask?: (v: string) => string;
}) {
  const valid = !hasError && (isValid ?? value.trim().length > 0);
  return (
    <div className="relative">
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete={autoComplete}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        spellCheck={spellCheck}
        enterKeyHint={enterKeyHint}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={e => onChange(mask ? maskInput(e, value, mask) : e.target.value)}
        onBlur={onBlur}
        className={`border w-full rounded-xl px-3.5 py-3 text-sm text-ink transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-faint focus:outline-none ${
          hasError
            ? 'border-red-400 bg-red-50/40 focus:border-red-400 focus:ring-2 focus:ring-red-100'
            : valid
              ? 'bg-white border-emerald-400 focus:border-ink/40 focus:ring-2 focus:ring-ink/5 dark:bg-warm'
              : 'border-mist bg-white focus:border-ink/40 focus:ring-2 focus:ring-ink/5 dark:bg-warm'
        } read-only:!bg-warm/60 read-only:text-mid disabled:bg-paper disabled:text-faint`}
      />
      {valid && (
        <IconCheckDraw
          size={14}
          strokeWidth={2.5}
          strokeLinejoin="miter"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-emerald-500"
        />
      )}
    </div>
  );
}
