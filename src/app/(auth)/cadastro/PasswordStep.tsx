'use client';
import Link from 'next/link';

import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { IconCheck, IconCheckCircle, IconEye, IconEyeOff } from '@/components/ui/Icon';
import { maskInput } from '@/lib/shared/maskInput';
import { maskPhone, maskCpf } from '@/lib/shared/masks';
import { PASSWORD_MAX } from '@/lib/validation/password';
import { validatePhone, validateCpf } from '@/lib/validation/signup';

import { ErrorBox, FieldError } from './RegisterSteps';

// Etapa 3 do cadastro (page.tsx): senha, telefone, CPF e o aceite.

/** Etapa 3: senha e dados extras. */
export function PasswordStep({
  email,
  password,
  setPassword,
  confirm,
  setConfirm,
  phone,
  setPhone,
  cpf,
  setCpf,
  lgpd,
  setLgpd,
  showPass,
  setShowPass,
  error,
  loading,
  fieldErrors,
  setFieldError,
  blurValidate,
  handleRegister,
}: {
  email: string;
  password: string;
  setPassword: (v: string) => void;
  confirm: string;
  setConfirm: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  cpf: string;
  setCpf: (v: string) => void;
  lgpd: boolean;
  setLgpd: (v: boolean) => void;
  showPass: boolean;
  setShowPass: (v: boolean | ((v: boolean) => boolean)) => void;
  error: string;
  loading: boolean;
  fieldErrors: Record<string, string>;
  setFieldError: (field: string, msg?: string) => void;
  blurValidate: (field: string, result: { ok: boolean; error?: string }) => void;
  handleRegister: (e: React.FormEvent) => void;
}) {
  return (
    <>
      <div className="border mb-6 flex items-center gap-3 rounded-xl border-green-200 bg-green-50 p-3">
        <IconCheckCircle
          size={18}
          strokeWidth={2}
          strokeLinecap="butt"
          strokeLinejoin="miter"
          className="shrink-0 text-green-600"
        />
        <p className="text-sm font-medium text-green-700">E-mail confirmado! Agora crie sua senha.</p>
      </div>

      <h1 className="font-display mb-6 text-[2rem] font-normal text-ink">Crie sua senha</h1>

      {error && <ErrorBox msg={error} />}

      <form onSubmit={handleRegister} noValidate className="flex flex-col gap-5">
        <div>
          <label htmlFor="cad-senha" className="label">
            Senha
          </label>
          <div className="relative">
            <input
              id="cad-senha"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={e => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldError('password');
              }}
              className="input pr-11 text-base"
              placeholder="8+ caracteres, evite senhas comuns"
              autoComplete="new-password"
              maxLength={PASSWORD_MAX}
              aria-invalid={!!fieldErrors.password}
              aria-describedby={fieldErrors.password ? 'err-password' : 'forca-senha'}
              enterKeyHint="next"
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShowPass(p => !p)}
              aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute top-1/2 right-0.5 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-faint transition-[color,scale] duration-150 hover:text-ink active:scale-90"
            >
              {showPass ? (
                <IconEye size={18} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" />
              ) : (
                <IconEyeOff size={18} strokeWidth={1.5} strokeLinecap="butt" strokeLinejoin="miter" />
              )}
            </button>
          </div>
          <FieldError id="err-password" msg={fieldErrors.password} />
          {/* Com erro no campo, o medidor não repete a mesma mensagem. */}
          {!fieldErrors.password && <PasswordStrength id="forca-senha" password={password} email={email} />}
        </div>

        <div>
          <label htmlFor="cad-senha2" className="label">
            Repita a senha
          </label>
          <input
            id="cad-senha2"
            type="password"
            value={confirm}
            onChange={e => {
              setConfirm(e.target.value);
              if (fieldErrors.confirm) setFieldError('confirm');
            }}
            className="input text-base"
            placeholder="Digite a senha novamente"
            autoComplete="new-password"
            maxLength={PASSWORD_MAX}
            aria-invalid={!!fieldErrors.confirm}
            aria-describedby={fieldErrors.confirm ? 'err-confirm' : undefined}
          />
          <FieldError id="err-confirm" msg={fieldErrors.confirm} />
          {confirm && password === confirm && (
            <p className="mt-1.5 flex animate-fade-in items-center gap-1 text-xs text-green-700">
              <IconCheck size={12} strokeWidth={2.5} />
              Senhas iguais
            </p>
          )}
        </div>

        {/* Dados opcionais em accordeon */}
        <details id="optional-data" className="border border-mist overflow-hidden rounded-2xl">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 py-3 text-sm text-mid transition-colors select-none hover:text-ink">
            + Adicionar telefone e CPF (opcional)
          </summary>
          <div className="flex flex-col gap-4 px-4 pt-3 pb-4">
            <div>
              <label htmlFor="cad-tel" className="label">
                Telefone / WhatsApp
              </label>
              <input
                id="cad-tel"
                type="tel"
                value={phone}
                onChange={e => {
                  setPhone(maskInput(e, phone, maskPhone));
                  if (fieldErrors.phone) setFieldError('phone');
                }}
                onBlur={() => phone && blurValidate('phone', validatePhone(phone))}
                className="input"
                placeholder="(47) 99999-0000"
                autoComplete="tel"
                inputMode="tel"
                aria-invalid={!!fieldErrors.phone}
                aria-describedby={fieldErrors.phone ? 'err-phone' : undefined}
              />
              <FieldError id="err-phone" msg={fieldErrors.phone} />
            </div>
            <div>
              <label htmlFor="cad-cpf" className="label">
                CPF
              </label>
              <input
                id="cad-cpf"
                type="text"
                inputMode="numeric"
                value={cpf}
                onChange={e => {
                  setCpf(maskInput(e, cpf, maskCpf));
                  if (fieldErrors.cpf) setFieldError('cpf');
                }}
                onBlur={() => cpf && blurValidate('cpf', validateCpf(cpf))}
                className="input"
                placeholder="000.000.000-00"
                autoComplete="off"
                aria-invalid={!!fieldErrors.cpf}
                aria-describedby={fieldErrors.cpf ? 'err-cpf' : undefined}
              />
              <FieldError id="err-cpf" msg={fieldErrors.cpf} />
            </div>
          </div>
        </details>

        {/* Checkbox de verdade (peer): antes um <div onClick> dentro do
          <label> mudava o estado duas vezes por toque (o clique do div
          e o do label no input escondido) e a caixa nunca marcava. */}
        <label className="group flex min-h-11 cursor-pointer items-start gap-3 py-1">
          <input
            id="cad-lgpd"
            type="checkbox"
            className="peer sr-only"
            checked={lgpd}
            onChange={e => {
              setLgpd(e.target.checked);
              if (fieldErrors.lgpd) setFieldError('lgpd');
            }}
            aria-invalid={!!fieldErrors.lgpd}
            aria-describedby={fieldErrors.lgpd ? 'err-lgpd' : undefined}
          />
          <span
            aria-hidden="true"
            className="border mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-mist-d text-transparent transition-colors group-hover:border-clay/60 peer-checked:border-clay peer-checked:bg-clay peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-clay/40 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-paper"
          >
            <svg
              aria-hidden="true"
              width="11"
              height="11"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
            >
              <polyline points="2 6 5 9 10 3" />
            </svg>
          </span>
          <span className="text-[13px] leading-relaxed text-mid">
            Li e aceito os{' '}
            <Link
              href="/termos"
              className="text-clay underline underline-offset-2"
              target="_blank"
              rel="noopener noreferrer"
            >
              Termos de Uso
            </Link>{' '}
            e a{' '}
            <Link
              href="/privacidade"
              className="text-clay underline underline-offset-2"
              target="_blank"
              rel="noopener noreferrer"
            >
              Política de Privacidade
            </Link>
          </span>
        </label>
        <FieldError id="err-lgpd" msg={fieldErrors.lgpd} />

        {/* aria-disabled: segura o foco durante a checagem e o envio (o
            clique repetido é ignorado em handleRegister). */}
        <button
          type="submit"
          aria-disabled={loading || undefined}
          className="btn-primary flex h-13 w-full items-center justify-center gap-2 text-[14px] font-semibold tracking-wide aria-disabled:cursor-wait"
        >
          {loading ? (
            <>
              <span className="spinner" /> Criando conta…
            </>
          ) : (
            'Criar minha conta'
          )}
        </button>
      </form>
    </>
  );
}
