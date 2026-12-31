'use client';
import React, { useId, useState } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';
import {
  IconStore,
  IconImage,
  IconBox,
  IconTruck,
  IconEdit,
  IconPin,
  IconPhone,
  IconClock,
  IconAlert,
  IconCheck,
  IconTrend,
  IconBolt,
  IconShield,
  IconRuler,
  IconGift,
  IconBell,
  IconCard,
  IconReceipt,
  IconSettings,
  IconInfo,
  IconInventory,
  IconMail,
} from '@/components/ui/Icon';
import { formatKeepingCaret, isDigit } from '@/lib/shared/maskInput';
import { parseBRL } from '@/lib/shared/parseBRL';

/* ── Card container ────────────────────────────────────────────────────── */
export const CARD_ICON_MAP: Record<string, React.FC<{ size?: number; className?: string }>> = {
  loja: IconStore,
  vitrine: IconImage,
  produto: IconBox,
  entrega: IconTruck,
  edit: IconEdit,
  pin: IconPin,
  phone: IconPhone,
  clock: IconClock,
  alert: IconAlert,
  check: IconCheck,
  trend: IconTrend,
  bolt: IconBolt,
  shield: IconShield,
  ruler: IconRuler,
  gift: IconGift,
  bell: IconBell,
  card: IconCard,
  receipt: IconReceipt,
  settings: IconSettings,
  info: IconInfo,
  inventory: IconInventory,
  mail: IconMail,
  book: IconShield,
  megaphone: IconBell,
  frame: IconImage,
  timer: IconClock,
  tag: IconReceipt,
};

/* ── Campos ────────────────────────────────────────────────────────────── */
export function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>;
}
export function Divider({ label }: { label: string }) {
  return (
    <div className="-mx-5 flex items-center gap-3 border-t border-warm px-5 pt-3 pb-0.5">
      <span className="text-[15px] font-bold text-ink sm:text-[14px]">{label}</span>
    </div>
  );
}
export function Info({ children }: { children: React.ReactNode }) {
  return (
    <div className="border -mt-1 flex gap-2 rounded-sm border-blue-100 bg-blue-50 px-3 py-2.5">
      <IconInfo size={13} className="mt-0.5 shrink-0 text-blue-400" />
      <p className="text-[15px] leading-snug text-blue-700 sm:text-[13px]">{children}</p>
    </div>
  );
}
// Exemplos nos campos com "Ex.:" e mais claros: sem isso "Rua das Flores",
// "Centro" etc. pareciam valores já salvos. Formatos (CNPJ, CEP, URL) ficam
// como estão.
function examplePlaceholder(p?: string) {
  if (!p || /^https?:/.test(p) || /0{3,}/.test(p)) return p;
  return `Ex.: ${p}`;
}

// inputMode/type certos trazem o teclado certo no celular (números pro
// CEP, telefone pro WhatsApp, @ pro e-mail); antes todo campo abria o
// teclado de letras.
export function F({
  label,
  value,
  onChange,
  hint,
  placeholder,
  maxLength,
  type = 'text',
  inputMode,
  autoComplete,
  mask,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Máscara (CNPJ, CEP, telefone): aplicada sem o cursor pular para o fim. */
  mask?: (v: string) => string;
  hint?: string;
  placeholder?: string;
  maxLength?: number;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        onChange={e =>
          onChange(
            mask
              ? formatKeepingCaret(e.currentTarget, mask, isDigit, {
                  prev: value,
                  inputType: (e.nativeEvent as InputEvent).inputType,
                })
              : e.target.value,
          )
        }
        placeholder={examplePlaceholder(placeholder)}
        maxLength={maxLength}
        {...(type === 'url' || type === 'email'
          ? { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }
          : {})}
        className="panel-input placeholder:text-faint/60 placeholder:italic"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}
export function TA({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={e => onChange(e.target.value)}
        rows={rows}
        placeholder={examplePlaceholder(placeholder)}
        className="panel-input resize-y placeholder:text-faint/60 placeholder:italic"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}
export function Toggle({
  label,
  checked,
  onChange,
  hint,
  warn,
  disabled,
  confirmOn,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
  warn?: string;
  disabled?: boolean;
  /** Ligar para a venda ou a cobrança de verdade: pergunta em palavras antes. */
  confirmOn?: { message: string; detail: string; confirmLabel: string };
}) {
  async function toggle() {
    if (!checked && confirmOn) {
      const { confirmed } = await confirmDialog({ ...confirmOn, cancelLabel: 'Deixar como está' });
      if (!confirmed) return;
    }
    onChange(!checked);
  }
  // Chave maior e com "Ligado"/"Desligado" escrito ao lado: só a cor da
  // bolinha não dizia a quem não está acostumado se a opção estava valendo.
  return (
    <div>
      <label
        className={`flex min-h-12 items-center gap-3 select-none ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
      >
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          disabled={disabled}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-150 ${checked ? 'bg-clay' : 'bg-mist-d'}`}
        >
          <span
            className={`bg-white absolute top-0.5 left-0.5 h-6 w-6 rounded-full shadow-sm transition-transform duration-150 motion-reduce:transition-none ${checked ? 'translate-x-5' : 'translate-x-0'}`}
          />
        </button>
        <span className="min-w-0 flex-1 text-[15px] leading-snug font-semibold text-ink">{label}</span>
        <span
          aria-hidden="true"
          className={`shrink-0 text-[15px] font-semibold sm:text-[13px] ${checked ? 'text-clay' : 'text-faint'}`}
        >
          {checked ? 'Ligado' : 'Desligado'}
        </span>
      </label>
      {hint && <p className="mt-1 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
      {checked && warn && (
        <p className="mt-1.5 text-[15px] leading-snug font-semibold text-clay sm:text-[13px]">{warn}</p>
      )}
    </div>
  );
}

export function Num({
  label,
  value,
  onChange,
  hint,
  min,
  max,
  money,
  reais = money,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Valor em reais: mostra sempre com centavos (0,80, não 0,8). */
  money?: boolean;
  /**
   * Lê como dinheiro ("1.000" = mil, "1.299,90"). Sem isso o ponto é
   * decimal, como na latitude; num campo em R$, "1.000" virava R$ 1,00.
   */
  reais?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // Apagar tudo passa por cada resto do número: 199 virava 1 e era o 1 que
  // ficava gravado (frete grátis a partir de R$ 1,00).
  const [before, setBefore] = useState(value);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-semibold text-ink sm:text-[14px]">
        {label}
      </label>
      {/* Texto livre enquanto edita: antes apagar o campo pra digitar outro
          número fazia ele voltar pra 0 na hora. Campo vazio ao sair volta
          pro último valor válido. */}
      <input
        id={id}
        type="text"
        inputMode={min !== undefined && min >= 0 ? 'decimal' : undefined}
        value={draft ?? (money ? value.toFixed(2) : String(value)).replace('.', ',')}
        onFocus={() => {
          setBefore(value);
          setDraft(String(value).replace('.', ','));
        }}
        onChange={e => {
          setDraft(e.target.value);
          if (!e.target.value.trim()) {
            onChange(before);
            return;
          }
          const n = reais ? parseBRL(e.target.value) : parseFloat(e.target.value.replace(',', '.'));
          if (Number.isFinite(n)) onChange(clamp(n));
        }}
        onBlur={() => setDraft(null)}
        className="panel-input"
      />
      {hint && <p className="mt-1.5 text-[15px] leading-snug text-mid sm:text-[13px]">{hint}</p>}
    </div>
  );
}
