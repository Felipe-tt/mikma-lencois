import Link from 'next/link';

import { CpfLockedHint } from '@/components/contact/CpfLockedHint';
import { Field, FieldError } from '@/components/ui/Field';
import { maskCpf, maskPhone, isValidCpf, isValidPhone } from '@/lib/shared/masks';

import { EMAIL_RE, clearGuestDraft, phoneDigits, phoneMask, saveGuestDraft } from './checkoutHelpers';
import { Input } from './CheckoutInput';
import type { CheckoutModel } from './checkoutModel';
import { Section } from './CheckoutSection';

// Etapa 1: identificação.
export function IdentificationStep({ f }: { f: CheckoutModel }) {
  const {
    isGuest,
    logout,
    requireAuth,
    termsOk,
    setTermsOk,
    guestSaved,
    cpfLocked,
    router,
    step,
    s1done,
    customer,
    setCustomer,
    emailSuggestion,
    shownErrors,
    goToStep,
    advanceToStep2,
  } = f;
  return (
    <>
      {/* ── Seção 1: Identificação ── */}
      <Section
        num={1}
        label="Identificação"
        open={step === 1}
        done={s1done}
        onEdit={() => goToStep(1)}
        summary={[customer.name.trim(), isGuest ? customer.email.trim() : '', customer.phone]
          .filter(Boolean)
          .join(' · ')}
      >
        <div className="flex flex-col gap-4">
          <Field variant="loja" id="co-name" label="Nome completo" error={shownErrors.name}>
            {f => (
              <Input
                {...f}
                value={customer.name}
                onChange={v => setCustomer(c => ({ ...c, name: v }))}
                placeholder="Como consta no documento"
                required
                hasError={!!shownErrors.name}
                autoComplete="name"
                autoCapitalize="words"
              />
            )}
          </Field>
          {isGuest && (
            <p className="-mb-1 text-[12px] text-faint">
              Comprando sem cadastro.{' '}
              {/* Quem já tem conta entra aqui mesmo: o carrinho vai junto
                        (api/auth/merge-guest) e os dados salvos preenchem o resto. */}
              <button
                type="button"
                onClick={() => requireAuth(() => {}, 'Entre na sua conta. O carrinho vai junto.')}
                className="relative font-semibold text-clay underline underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3 hover:text-ink"
              >
                Já tem conta? Entrar
              </button>
              {guestSaved && (
                <>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => {
                      clearGuestDraft();
                      void logout().then(() => router.push('/'));
                    }}
                    className="underline decoration-mist-d underline-offset-4 hover:text-ink"
                  >
                    Não é você? Sair
                  </button>
                </>
              )}
            </p>
          )}
          {isGuest && (
            <Field
              variant="loja"
              id="co-email"
              label="E-mail"
              error={shownErrors.email}
              extra={
                <>
                  {/* Convidado com e-mail errado fica sem comprovante, sem
                        andamento e sem o link de acesso ao pedido. */}
                  {!shownErrors.email && emailSuggestion && (
                    <p className="mt-1.5 text-[12px] text-mid">
                      Você quis dizer{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setCustomer(c => ({ ...c, email: emailSuggestion }));
                          saveGuestDraft({ email: emailSuggestion });
                        }}
                        className="font-medium text-clay underline underline-offset-2"
                      >
                        {emailSuggestion}
                      </button>
                      ?
                    </p>
                  )}
                  {!shownErrors.email && (
                    <p className="mt-1.5 text-[11.5px] text-faint">Para o comprovante e o acompanhamento do pedido.</p>
                  )}
                </>
              }
            >
              {f => (
                <Input
                  {...f}
                  value={customer.email}
                  onChange={v => {
                    setCustomer(c => ({ ...c, email: v }));
                    saveGuestDraft({ email: v.trim() });
                  }}
                  type="email"
                  placeholder="seu@email.com"
                  required
                  hasError={!!shownErrors.email}
                  isValid={EMAIL_RE.test(customer.email.trim())}
                  autoComplete="email"
                  spellCheck={false}
                />
              )}
            </Field>
          )}
          <div className="grid grid-cols-1 gap-3 min-[440px]:grid-cols-2">
            <Field
              variant="loja"
              id="co-cpf"
              label="CPF"
              error={shownErrors.cpf}
              extra={cpfLocked && !shownErrors.cpf && <CpfLockedHint />}
            >
              {f => (
                <Input
                  {...f}
                  value={customer.cpf}
                  onChange={v => {
                    if (!cpfLocked) setCustomer(c => ({ ...c, cpf: maskCpf(v) }));
                  }}
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  readOnly={cpfLocked}
                  mask={maskCpf}
                  required
                  hasError={!!shownErrors.cpf}
                  isValid={isValidCpf(customer.cpf)}
                  autoComplete="off"
                />
              )}
            </Field>
            {/* Sem maxLength nos campos com máscara: cortava o valor colado
                      com espaços ou +55 antes da máscara (que já limita). */}
            <Field variant="loja" id="co-phone" label="Celular / WhatsApp" error={shownErrors.phone}>
              {f => (
                <Input
                  {...f}
                  value={customer.phone}
                  onChange={v => setCustomer(c => ({ ...c, phone: maskPhone(phoneDigits(v)) }))}
                  type="tel"
                  placeholder="(47) 99999-0000"
                  mask={phoneMask}
                  enterKeyHint={isGuest ? 'next' : 'go'}
                  required
                  hasError={!!shownErrors.phone}
                  isValid={isValidPhone(customer.phone)}
                  autoComplete="tel-national"
                />
              )}
            </Field>
          </div>
          {isGuest && (
            <div>
              <label className="-my-2 flex cursor-pointer items-start gap-3 py-2 text-[12.5px] leading-relaxed text-mid">
                <input
                  id="co-terms"
                  type="checkbox"
                  checked={termsOk}
                  onChange={e => {
                    setTermsOk(e.target.checked);
                    saveGuestDraft({ terms: e.target.checked });
                  }}
                  aria-invalid={!!shownErrors.terms}
                  aria-describedby={shownErrors.terms ? 'co-terms-err' : undefined}
                  className={`mt-px h-5 w-5 shrink-0 rounded-sm accent-clay ${shownErrors.terms ? 'outline-2 outline-offset-1 outline-red-400' : ''}`}
                />
                <span>
                  Li e aceito os{' '}
                  <Link href="/termos" target="_blank" className="text-clay underline underline-offset-2">
                    termos de uso
                  </Link>{' '}
                  e a{' '}
                  <Link href="/privacidade" target="_blank" className="text-clay underline underline-offset-2">
                    política de privacidade
                  </Link>
                  .
                </span>
              </label>
              <FieldError id="co-terms-err" msg={shownErrors.terms} />
            </div>
          )}
          <button
            type="button"
            onClick={() => advanceToStep2()}
            className="mt-1 h-12 w-full rounded-full bg-ink text-[15px] font-semibold text-paper transition-[background-color,scale] duration-150 hover:bg-mid active:scale-[0.99]"
          >
            Continuar para endereço
          </button>
        </div>
      </Section>
    </>
  );
}
