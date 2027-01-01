'use client';

import type { Dispatch, SetStateAction } from 'react';

import { PanelField as Field } from '@/components/panel/PanelField';
import { Checkbox } from '@/components/ui/Checkbox';
import { IconAlert } from '@/components/ui/Icon';
import { Select } from '@/components/ui/Select';
import {
  couponValueToSave,
  formatCouponAmount,
  parseCouponAmount,
  tidyCouponAmount,
} from '@/lib/payments/couponAmount';
import { couponExpiryDate, type CouponExpiry } from '@/lib/payments/orderPricing';
import { formatKeepingCaret } from '@/lib/shared/maskInput';
import { TIME_ZONE } from '@/lib/utils/format';

import { couponOffer, longDate, perCustomerText } from './couponText';

// Formulário da tela de cupons do painel (novo ou mudando um cupom).

export interface Coupon {
  id: string;
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  minOrderCents: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt?: CouponExpiry;
  maxUsesPerCustomer?: number | null;
  firstPurchaseOnly?: boolean;
}
// Os números ficam como texto enquanto a pessoa digita: guardados como
// Number, apagar o campo virava 0 na hora e o "0" voltava para a tela.
export interface FormState {
  code: string;
  type: 'percent' | 'fixed';
  value: string;
  minOrderReais: string;
  maxUses: string;
  expiresAt: string;
  perCustomer: number;
  firstPurchaseOnly: boolean;
}

/** Cupom salvo para os campos do formulário (editar). */
export function couponToForm(c: Coupon): FormState {
  const end = c.expiresAt ? couponExpiryDate(c.expiresAt) : null;
  return {
    code: c.code || c.id,
    type: c.type,
    value: formatCouponAmount(c.type === 'fixed' ? c.value / 100 : c.value, c.type),
    minOrderReais: c.minOrderCents > 0 ? formatCouponAmount(c.minOrderCents / 100, 'fixed') : '',
    maxUses: c.maxUses ? String(c.maxUses) : '',
    expiresAt: end ? end.toLocaleDateString('en-CA', { timeZone: TIME_ZONE }) : '',
    perCustomer: c.maxUsesPerCustomer ?? 0,
    firstPurchaseOnly: !!c.firstPurchaseOnly,
  };
}

/** Formulário do cupom: novo ou editando um que já existe (`editing`, o código não muda). */
export function CouponForm({
  form,
  setForm,
  saving,
  error,
  onCreate,
  editing,
}: {
  form: FormState;
  setForm: Dispatch<SetStateAction<FormState>>;
  saving: boolean;
  error: string;
  onCreate: () => void;
  editing: boolean;
}) {
  const amount = parseCouponAmount(form.value);
  const minReais = parseCouponAmount(form.minOrderReais);
  const uses = Number(form.maxUses);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (!saving) onCreate();
      }}
      noValidate
      aria-labelledby="cupom-novo-titulo"
      className="bg-paper border border-mist mb-6 rounded-xl p-5 motion-safe:animate-fade-down"
    >
      <h2 id="cupom-novo-titulo" className="mb-4 text-[15px] font-bold text-ink sm:text-[14px]">
        {editing ? (
          <>
            Mudar o cupom <span className="font-mono">{form.code}</span>
          </>
        ) : (
          'Novo cupom'
        )}
      </h2>

      <div className="flex flex-col gap-4">
        <Field
          label="Código do cupom"
          required={!editing}
          hint={
            editing
              ? 'O código não muda. Para usar outro código, crie um cupom novo.'
              : 'É o que o cliente digita na hora de comprar.'
          }
        >
          {p => (
            <input
              {...p}
              value={form.code}
              readOnly={editing}
              autoFocus={!editing}
              // Código não é palavra: sem corretor trocando "VERAO20" e já em maiúsculas no teclado.
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={30}
              onChange={e => {
                const code = formatKeepingCaret(
                  e.currentTarget,
                  v => v.toUpperCase(),
                  () => true,
                );
                setForm(f => ({ ...f, code }));
              }}
              placeholder="Ex: VERAO20, BEMVINDO10"
              className="panel-input font-mono uppercase placeholder:font-sans placeholder:normal-case read-only:bg-warm read-only:text-mid"
            />
          )}
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Tipo de desconto">
            {p => (
              <Select
                value={form.type}
                onChange={v => setForm(f => ({ ...f, type: v as 'percent' | 'fixed' }))}
                options={[
                  { value: 'percent', label: 'Porcentagem (ex: 10% off)' },
                  { value: 'fixed', label: 'Valor fixo (ex: R$ 20 off)' },
                ]}
                triggerId={p.id}
                triggerClassName="panel-input flex items-center justify-between gap-2 cursor-pointer"
              />
            )}
          </Field>
          <Field label={form.type === 'percent' ? 'Quantos % de desconto?' : 'Quantos R$ de desconto?'} required>
            {p => (
              // Texto com teclado decimal: o type="number" perdia a
              // vírgula do teclado brasileiro ("10,5" virava 105).
              <div className="relative">
                {form.type === 'fixed' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-mid"
                  >
                    R$
                  </span>
                )}
                <input
                  {...p}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.value}
                  onChange={e => setForm(f => ({ ...f, value: e.target.value }))}
                  onBlur={() => setForm(f => ({ ...f, value: tidyCouponAmount(f.value, f.type) }))}
                  placeholder={form.type === 'percent' ? 'Ex: 10' : 'Ex: 20,00'}
                  className={`panel-input ${form.type === 'fixed' ? 'pl-12' : 'pr-10'}`}
                />
                {form.type === 'percent' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-mid"
                  >
                    %
                  </span>
                )}
              </div>
            )}
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Valor mínimo do pedido (R$)" hint="Deixe vazio para não exigir mínimo.">
            {p => (
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-mid"
                >
                  R$
                </span>
                <input
                  {...p}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.minOrderReais}
                  onChange={e => setForm(f => ({ ...f, minOrderReais: e.target.value }))}
                  onBlur={() => setForm(f => ({ ...f, minOrderReais: tidyCouponAmount(f.minOrderReais, 'fixed') }))}
                  placeholder="Sem mínimo"
                  className="panel-input pl-12"
                />
              </div>
            )}
          </Field>
          <Field label="Quantas vezes pode ser usado?">
            {p => (
              <input
                {...p}
                type="number"
                inputMode="numeric"
                min={1}
                value={form.maxUses}
                onChange={e => setForm(f => ({ ...f, maxUses: e.target.value }))}
                className="panel-input"
              />
            )}
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Quantas vezes cada cliente pode usar?">
            {p => (
              <Select
                value={String(form.firstPurchaseOnly ? 1 : form.perCustomer)}
                onChange={v => setForm(f => ({ ...f, perCustomer: Number(v) }))}
                disabled={form.firstPurchaseOnly}
                options={[
                  { value: '1', label: '1 vez' },
                  { value: '2', label: '2 vezes' },
                  { value: '3', label: '3 vezes' },
                  { value: '0', label: 'Sem limite' },
                ]}
                triggerId={p.id}
                triggerClassName="panel-input flex items-center justify-between gap-2 cursor-pointer"
              />
            )}
          </Field>
          <label className="flex cursor-pointer items-start gap-2.5 sm:mt-7">
            <Checkbox
              checked={form.firstPurchaseOnly}
              onChange={e =>
                setForm(f => ({
                  ...f,
                  firstPurchaseOnly: e.target.checked,
                  perCustomer: e.target.checked ? 1 : f.perCustomer,
                }))
              }
              className="mt-px"
            />
            <span className="text-[15px] leading-snug text-ink sm:text-[13px]">
              Só na primeira compra
              <span className="block text-[14px] text-mid sm:text-[12px]">
                Uma vez por cliente, e só para quem ainda não tem pedido pago.
              </span>
            </span>
          </label>
        </div>

        <Field label="Data de validade" hint="Deixe em branco para o cupom nunca expirar.">
          {p => (
            <input
              {...p}
              type="date"
              value={form.expiresAt}
              onChange={e => setForm(f => ({ ...f, expiresAt: e.target.value }))}
              className="panel-input"
            />
          )}
        </Field>

        {/* A frase que o cliente entenderia, montada com o que está nos
            campos: a pessoa confere antes de criar. */}
        {amount > 0 && (
          <div className="border rounded-xl border-clay-l/25 bg-clay-l/5 px-4 py-3">
            <p className="text-[14px] font-semibold text-mid sm:text-[12px]">Como fica para o cliente</p>
            <p className="mt-1 text-[15px] leading-snug text-ink sm:text-[13px]">
              Quem digitar <strong className="font-mono">{form.code || 'o código'}</strong> ganha{' '}
              <strong>
                {couponOffer(
                  form.type,
                  form.type === 'fixed' ? couponValueToSave(amount, 'fixed') : amount,
                  minReais > 0 ? couponValueToSave(minReais, 'fixed') : 0,
                )}
              </strong>
              .{' '}
              {Number.isInteger(uses) && uses > 0 ? `Vale ${uses} ${uses === 1 ? 'vez' : 'vezes'} no total, ` : 'Vale '}
              {perCustomerText(form.perCustomer, form.firstPurchaseOnly)}
              {form.expiresAt
                ? `, até ${longDate(new Date(form.expiresAt + 'T12:00:00-03:00'))}.`
                : ', sem data para acabar.'}
            </p>
          </div>
        )}
      </div>

      {/* Junto do botão: no topo, o aviso ficava fora da tela do celular. */}
      {error && (
        <div
          role="alert"
          className="border mt-4 flex items-center gap-1 rounded-lg border-red-200 bg-red-50 px-4 py-3 text-[15px] font-semibold text-red-700 sm:text-[12px]"
        >
          <IconAlert size={11} />
          {error}
        </div>
      )}
      <button
        type="submit"
        aria-disabled={saving || undefined}
        aria-busy={saving}
        className="btn-sending mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3.5 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/80 active:scale-[0.99] aria-disabled:active:scale-100 sm:text-sm"
      >
        {saving ? (
          <>
            <span className="spinner" />
            {editing ? 'Salvando…' : 'Criando…'}
          </>
        ) : editing ? (
          'Salvar mudanças'
        ) : (
          'Criar cupom'
        )}
      </button>
    </form>
  );
}
