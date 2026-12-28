import { useEffect, useRef } from 'react';

import { IconCheckDraw, IconClose } from '@/components/ui/Icon';
import { formatCurrency } from '@/lib/utils/format';

import type { CartModel } from './cartModel';

// Cupom: abrir, aplicar e tirar.
export function CouponBox({ f }: { f: CartModel }) {
  const {
    couponCode,
    setCouponCode,
    couponOpen,
    setCouponOpen,
    couponError,
    setCouponError,
    couponLoading,
    coupon,
    applyCoupon,
    removeCoupon,
  } = f;
  // O campo some quando o cupom entra (e o cupom some quando sai): sem
  // isso o foco caía no começo da página e quem usa teclado ou leitor de
  // tela perdia onde estava. Só depois de aplicar aqui, não no cupom que
  // já vem gravado ao abrir o carrinho.
  const addRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const code = coupon?.code;
  useEffect(() => {
    if (code && couponOpen) removeRef.current?.focus();
  }, [code, couponOpen]);
  return (
    <>
      {/* Cupom */}
      <div className="mt-4 border-t border-mist/70 pt-4">
        {/* Anuncia o que o cupom fez (o quadro verde troca o campo sem aviso). */}
        <p aria-live="polite" className="sr-only">
          {coupon ? `Cupom ${coupon.code} aplicado. Você economiza ${formatCurrency(coupon.discount)}.` : ''}
        </p>
        {!couponOpen && !coupon ? (
          <button
            ref={addRef}
            onClick={() => setCouponOpen(true)}
            className="-my-3.5 flex items-center gap-2 rounded-full py-3.5 pr-3 text-xs font-medium text-mid transition-colors hover:text-clay"
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
              <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
            </svg>
            Adicionar cupom de desconto
          </button>
        ) : coupon ? (
          <div className="border flex animate-fade-in items-center justify-between rounded-2xl border-emerald-200 bg-emerald-50 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <IconCheckDraw
                size={14}
                strokeWidth={2.5}
                strokeLinecap="butt"
                strokeLinejoin="miter"
                className="shrink-0 text-emerald-700"
              />
              {/* O que o cupom fez em reais, em frase: antes era o código em
                  caixa alta espaçada e "R$ X de desconto" miúdo ao lado. */}
              <div className="flex flex-col gap-0.5">
                <span className="text-[13px] text-emerald-800">
                  Cupom <span className="font-semibold">{coupon.code}</span> aplicado
                </span>
                <span className="tabular-nums text-xs text-emerald-700">
                  Você economiza <strong className="font-semibold">{formatCurrency(coupon.discount)}</strong>
                </span>
              </div>
            </div>
            <button
              ref={removeRef}
              type="button"
              aria-label={`Remover cupom ${coupon.code}`}
              onClick={() => {
                removeCoupon();
                setCouponOpen(false);
                requestAnimationFrame(() => addRef.current?.focus());
              }}
              className="-mx-2 -my-3 rounded-full px-2 py-3 text-xs font-medium text-mid transition-colors hover:text-red-600"
            >
              Remover
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-2">
              <input
                value={couponCode}
                onChange={e => {
                  setCouponCode(e.target.value);
                  setCouponError('');
                }}
                placeholder="Código do cupom"
                aria-label="Código do cupom"
                aria-invalid={!!couponError || undefined}
                aria-describedby={couponError ? 'cupom-erro' : undefined}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                enterKeyHint="go"
                className={`input flex-1 text-sm uppercase placeholder:text-faint placeholder:normal-case ${couponError ? '!border-red-400' : ''}`}
                // Enter repetido enquanto confere mandava o mesmo cupom de novo.
                onKeyDown={e => e.key === 'Enter' && !couponLoading && applyCoupon()}
                autoFocus
              />
              <button
                onClick={applyCoupon}
                disabled={couponLoading || !couponCode.trim()}
                className="inline-flex min-w-[84px] items-center justify-center rounded-full bg-ink px-4 py-2.5 text-[13px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-clay active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50"
              >
                {couponLoading ? <span className="spinner-sm" /> : 'Aplicar'}
              </button>
              <button
                type="button"
                aria-label="Fechar cupom"
                onClick={() => {
                  setCouponOpen(false);
                  setCouponError('');
                }}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-warm hover:text-ink"
              >
                <IconClose strokeWidth={2} strokeLinejoin="miter" />
              </button>
            </div>
            {couponError && (
              <p id="cupom-erro" role="alert" className="animate-fade-in text-xs text-red-600">
                {couponError}
              </p>
            )}
          </div>
        )}
        {!couponOpen && couponError && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {couponError}
          </p>
        )}
      </div>
    </>
  );
}
