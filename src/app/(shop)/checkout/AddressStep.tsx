import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { maskCep, onlyDigits, isValidCep, BR_STATES } from '@/lib/shared/masks';
import { streetLine, cityLine } from '@/lib/shipping/address';

import { Input } from './CheckoutInput';
import type { CheckoutModel } from './checkoutModel';
import { Section } from './CheckoutSection';

// Etapa 2: endereço.
export function AddressStep({ f }: { f: CheckoutModel }) {
  const {
    step,
    s2done,
    addr,
    setAddr,
    cepLoading,
    cepMiss,
    setCepMiss,
    shippingLoading,
    lookupCep,
    shownErrors,
    goToStep,
    advanceToStep3,
  } = f;
  return (
    <>
      {/* ── Seção 2: Endereço ── */}
      <Section
        num={2}
        label="Endereço de entrega"
        open={step === 2}
        done={s2done}
        onEdit={() => goToStep(2)}
        summary={addr.street ? [streetLine(addr), cityLine(addr)].filter(Boolean).join(' · ') : undefined}
      >
        <div className="flex flex-col gap-4">
          {/* CEP */}
          <Field
            variant="loja"
            id="co-cep"
            label="CEP"
            error={shownErrors.cep}
            extra={
              !shownErrors.cep && cepMiss && cepMiss === onlyDigits(addr.cep) ? (
                <p role="status" className="mt-1.5 animate-fade-in text-[12px] text-mid">
                  Não achamos esse CEP. Confira os números ou preencha o endereço abaixo.
                </p>
              ) : (
                !isValidCep(addr.cep) && (
                  // Quem não sabe o CEP de cabeça parava aqui.
                  <a
                    href="https://buscacepinter.correios.com.br/app/endereco/index.php"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex min-h-8 items-center text-[12px] text-mid underline decoration-mist-d underline-offset-4 hover:text-ink"
                  >
                    Não sei meu CEP
                  </a>
                )
              )
            }
          >
            {f => (
              <div className="relative">
                <Input
                  {...f}
                  value={addr.cep}
                  onChange={v => {
                    const masked = maskCep(v);
                    setAddr(a => ({ ...a, cep: masked }));
                    setCepMiss('');
                    if (onlyDigits(masked).length === 8) lookupCep(masked);
                  }}
                  inputMode="numeric"
                  placeholder="00000-000"
                  mask={maskCep}
                  required
                  hasError={!!shownErrors.cep}
                  // CEP que não existe: sem o ✓ verde ao lado do "Não achamos".
                  isValid={isValidCep(addr.cep) && cepMiss !== onlyDigits(addr.cep)}
                  autoComplete="postal-code"
                />
                {(cepLoading || shippingLoading) && (
                  // spinner-dark: o claro (do botão escuro) sumia no campo branco. Fica
                  // à esquerda do ✓ do CEP válido, sem os dois um sobre o outro.
                  <span
                    className="pointer-events-none absolute top-1/2 right-9 flex -translate-y-1/2"
                    aria-hidden="true"
                  >
                    <span className="spinner-dark" />
                  </span>
                )}
              </div>
            )}
          </Field>
          {/* Rua */}
          <Field variant="loja" id="co-street" label="Logradouro" error={shownErrors.street}>
            {f => (
              <Input
                {...f}
                value={addr.street}
                onChange={v => setAddr(a => ({ ...a, street: v }))}
                placeholder="Rua, Avenida, Travessa…"
                required
                hasError={!!shownErrors.street}
                autoComplete="address-line1"
                autoCapitalize="words"
              />
            )}
          </Field>
          {/* Número + Complemento */}
          <div className="grid grid-cols-2 gap-3">
            <Field variant="loja" id="co-number" label="Número" error={shownErrors.number}>
              {f => (
                <Input
                  {...f}
                  value={addr.number}
                  onChange={v => setAddr(a => ({ ...a, number: v }))}
                  placeholder="123 ou S/N"
                  required
                  hasError={!!shownErrors.number}
                  autoComplete="off"
                />
              )}
            </Field>
            <Field variant="loja" id="co-complement" label="Complemento" optional>
              {f => (
                <Input
                  {...f}
                  value={addr.complement ?? ''}
                  onChange={v => setAddr(a => ({ ...a, complement: v }))}
                  placeholder="Apto, bloco…"
                  autoComplete="address-line2"
                />
              )}
            </Field>
          </div>
          {/* Bairro */}
          <Field variant="loja" id="co-neighborhood" label="Bairro" error={shownErrors.neighborhood}>
            {f => (
              <Input
                {...f}
                value={addr.neighborhood}
                onChange={v => setAddr(a => ({ ...a, neighborhood: v }))}
                required
                hasError={!!shownErrors.neighborhood}
                autoComplete="address-level3"
                autoCapitalize="words"
              />
            )}
          </Field>
          {/* Cidade + UF */}
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <Field variant="loja" id="co-city" label="Cidade" error={shownErrors.city}>
              {f => (
                <Input
                  {...f}
                  value={addr.city}
                  onChange={v => setAddr(a => ({ ...a, city: v }))}
                  required
                  hasError={!!shownErrors.city}
                  autoComplete="address-level2"
                  autoCapitalize="words"
                />
              )}
            </Field>
            <Field variant="loja" id="co-state" label="UF" error={shownErrors.state}>
              {f => (
                <Select
                  triggerId={f.id}
                  name="state"
                  value={addr.state}
                  onChange={v => setAddr(a => ({ ...a, state: v }))}
                  options={[{ value: '', label: '--' }, ...BR_STATES.map(uf => ({ value: uf, label: uf }))]}
                  triggerClassName={`w-full border px-3 py-3 text-sm bg-white dark:bg-warm focus:outline-none focus:ring-2 transition-[border-color,box-shadow] flex items-center justify-between gap-2 rounded-xl cursor-pointer ${shownErrors.state ? 'border-red-400 focus:ring-red-100' : 'border-mist hover:border-ink/20 focus:border-ink/40 focus:ring-ink/5'}`}
                />
              )}
            </Field>
          </div>
          <button
            type="button"
            onClick={() => advanceToStep3()}
            className="mt-1 h-12 w-full rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-mid active:scale-[0.99]"
          >
            Continuar para entrega
          </button>
        </div>
      </Section>
    </>
  );
}
