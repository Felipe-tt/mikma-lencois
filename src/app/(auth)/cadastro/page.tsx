'use client';
import { signInWithEmailAndPassword } from 'firebase/auth';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useEffect, Suspense } from 'react';

import { AuthStatusIcon } from '@/components/auth/AuthStatusIcon';
import { BrandLogo } from '@/components/BrandLogo';
import { useAuth } from '@/components/providers/AuthContext';
import { focusField } from '@/lib/auth/formFocus';
import { rememberLoginTicket } from '@/lib/auth/loginTicket.client';
import { consumeReturnTo } from '@/lib/auth/returnTo';
import { withSecondFactor } from '@/lib/auth/secondFactor';
import { auth } from '@/lib/firebase/client';
import { useFlash } from '@/lib/hooks/useFlash';
import { getRecaptchaToken } from '@/lib/platform/recaptcha.client';
import { userMessage } from '@/lib/platform/userMessage';
import { checkPassword } from '@/lib/validation/password';
import {
  validateName,
  validateEmail,
  validatePhone,
  validateCpf,
  suggestEmailFix,
  normalizeEmail,
} from '@/lib/validation/signup';

import { PasswordStep } from './PasswordStep';
import { AwaitingStep, EmailStep, RegisterAside, RegisterProgress, type Step } from './RegisterSteps';

const FIELD_IDS = {
  password: 'cad-senha',
  confirm: 'cad-senha2',
  phone: 'cad-tel',
  cpf: 'cad-cpf',
  lgpd: 'cad-lgpd',
} as const;

function RegisterContent() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();

  // Se a pessoa chegou aqui pelo botão do e-mail de confirmação
  // (/confirmar-email já validou o token), pula direto para a etapa de senha.
  const resumeEmail = params.get('email');
  const resumeStep = params.get('step');
  // O servidor confere o token do link de novo ao criar a conta.
  const resumeToken = params.get('token') ?? '';

  const [step, setStep] = useState<Step>(resumeStep === 'password' && resumeEmail ? 'password' : 'email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(resumeEmail ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [phone, setPhone] = useState('');
  const [cpf, setCpf] = useState('');
  const [lgpd, setLgpd] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const emailSuggestion = suggestEmailFix(email);

  function setFieldError(field: string, msg?: string) {
    setFieldErrors(prev => {
      const next = { ...prev };
      if (msg) next[field] = msg;
      else delete next[field];
      return next;
    });
  }
  // Erro que aparece ao sair de um campo: lido uma vez, pela região
  // educada abaixo, depois do campo seguinte (o erro do campo em si não é
  // role="alert", senão o envio com vários erros lia todos de uma vez).
  const [blurNotice, setBlurNotice] = useState('');
  function blurValidate(field: string, result: { ok: boolean; error?: string }) {
    setFieldError(field, result.ok ? undefined : result.error);
    setBlurNotice(result.ok ? '' : (result.error ?? ''));
  }
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resent, flashResent, clearResent] = useFlash(4000);

  // Só redireciona automaticamente fora do fluxo de senha (ex: login via
  // Google direto na etapa 1). O step 'done' cuida do próprio redirect
  // com um delay pra mostrar a telinha de sucesso antes de sair.
  useEffect(() => {
    if (user && step !== 'password' && step !== 'done') router.push(consumeReturnTo() ?? '/');
  }, [user, step, router]);

  // Countdown para reenvio
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  function normalizedName() {
    const r = validateName(name);
    return r.ok ? r.value : name.trim();
  }

  // ── Step 1: envia link de confirmação por e-mail ─────────────────────────
  async function handleSendLink(e: React.FormEvent) {
    e.preventDefault();
    // O botão fica com aria-disabled (não disabled) enquanto envia: com
    // disabled o foco caía no <body> e o Tab seguinte voltava ao topo.
    if (loading) return;
    setError('');
    setBlurNotice('');
    const nameRes = validateName(name);
    const emailRes = validateEmail(email);
    const errs: Record<string, string> = {};
    if (!nameRes.ok) errs.name = nameRes.error;
    if (!emailRes.ok) errs.email = emailRes.error;
    setFieldErrors(errs);
    if (!nameRes.ok || !emailRes.ok) {
      focusField(errs.name ? 'cad-nome' : 'cad-email');
      return;
    }

    setLoading(true);
    try {
      await sendVerification();
      setStep('awaiting');
      setResendCooldown(60);
    } catch (err: unknown) {
      setError(userMessage(err, 'Não foi possível enviar o e-mail. Tente de novo.'));
    } finally {
      setLoading(false);
    }
  }

  // Manda (ou reenvia) o e-mail com o link de confirmação.
  async function sendVerification() {
    const recaptchaToken = await getRecaptchaToken('send_verification');
    const res = await fetch('/api/auth/send-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: normalizedName(), email: normalizeEmail(email), recaptchaToken }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error);
  }

  async function handleResend() {
    if (resendCooldown > 0 || loading) return;
    setLoading(true);
    setError('');
    clearResent();
    try {
      await sendVerification();
      setResendCooldown(60);
      flashResent();
    } catch (err: unknown) {
      setError(userMessage(err, 'Não foi possível reenviar agora. Tente de novo em instantes.'));
    } finally {
      setLoading(false);
    }
  }

  // ── Step 3: cria conta ───────────────────────────────────────────────────
  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError('');
    setBlurNotice('');
    // Desabilita o botão já durante a checagem da senha (carrega o zxcvbn e
    // consulta o HIBP pela rede): antes um duplo clique nesse intervalo
    // mandava dois cadastros e um deles voltava "e-mail já cadastrado".
    setLoading(true);
    let passRes: Awaited<ReturnType<typeof checkPassword>>;
    try {
      passRes = await checkPassword(password, { email });
    } catch {
      setLoading(false);
      setError('Não foi possível verificar a senha agora. Tente de novo.');
      focusField('cad-senha');
      return;
    }
    const phoneRes = validatePhone(phone);
    const cpfRes = validateCpf(cpf);
    const errs: Record<string, string> = {};
    if (!passRes.ok) errs.password = passRes.error ?? 'Senha inválida.';
    if (password !== confirm) errs.confirm = 'As senhas não são iguais.';
    if (!phoneRes.ok) errs.phone = phoneRes.error;
    if (!cpfRes.ok) errs.cpf = cpfRes.error;
    if (!lgpd) errs.lgpd = 'Aceite os termos para continuar.';
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      if (errs.phone || errs.cpf) {
        const el = document.getElementById('optional-data') as HTMLDetailsElement | null;
        if (el) el.open = true;
      }
      setLoading(false);
      // Primeiro campo com erro, na ordem da tela.
      const first = (['password', 'confirm', 'phone', 'cpf', 'lgpd'] as const).find(f => errs[f]);
      if (first) focusField(FIELD_IDS[first]);
      return;
    }

    try {
      const recaptchaToken = await getRecaptchaToken('register');
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizeEmail(email),
          password,
          phone: phoneRes.ok ? phoneRes.value || undefined : undefined,
          cpf: cpfRes.ok ? cpfRes.value || undefined : undefined,
          token: resumeToken,
          recaptchaToken,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        // CPF que já é de outra conta: o erro vai no próprio campo.
        if (d.field === 'cpf' && typeof d.error === 'string') {
          setFieldError('cpf', d.error);
          const el = document.getElementById('optional-data') as HTMLDetailsElement | null;
          if (el) el.open = true;
          focusField('cad-cpf');
          return;
        }
        throw new Error(d.error);
      }
      rememberLoginTicket(d.ticket);
      await withSecondFactor(() => signInWithEmailAndPassword(auth, normalizeEmail(email), password));
      setStep('done');
      setTimeout(() => router.push(consumeReturnTo() ?? '/'), 2000);
    } catch (err: unknown) {
      const msg = userMessage(err, 'Não foi possível criar a conta. Tente de novo.');
      setError(
        msg.includes('já está cadastrado')
          ? 'Este e-mail já tem conta. Entre com ele ou use "Esqueci minha senha" na tela de login.'
          : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  // ── Layout wrapper ───────────────────────────────────────────────────────
  const stepNum = step === 'email' ? 1 : step === 'awaiting' ? 2 : step === 'password' ? 3 : 3;

  return (
    <div className="bg-paper flex min-h-screen">
      {/* Painel esquerdo */}
      <RegisterAside />

      {/* Formulário */}
      <div className="flex min-h-screen flex-1 flex-col justify-center overflow-y-auto p-6 sm:p-12">
        <div className="mx-auto w-full max-w-[400px] py-10">
          <Link href="/" className="mb-8 flex lg:hidden">
            <BrandLogo alt="Mikma Lençóis – início" className="h-8 w-auto object-contain" />
          </Link>

          <p aria-live="polite" className="sr-only">
            {blurNotice}
          </p>

          {/* Indicador de progresso */}
          {step !== 'done' && <RegisterProgress stepNum={stepNum} />}

          {/* Cada etapa entra com um fade curto (só opacidade): antes a troca
              era seca e parecia que a página tinha recarregado. */}
          <div key={step} className="animate-fade-in">
            {/* ── ETAPA 1: nome + e-mail ── */}
            {step === 'email' && (
              <EmailStep
                name={name}
                setName={setName}
                email={email}
                setEmail={setEmail}
                error={error}
                setError={setError}
                loading={loading}
                fieldErrors={fieldErrors}
                setFieldError={setFieldError}
                blurValidate={blurValidate}
                emailSuggestion={emailSuggestion}
                handleSendLink={handleSendLink}
              />
            )}

            {/* ── ETAPA 2: aguardando clique no e-mail ── */}
            {step === 'awaiting' && (
              <AwaitingStep
                email={email}
                error={error}
                loading={loading}
                resent={resent}
                resendCooldown={resendCooldown}
                handleResend={handleResend}
                onOtherEmail={() => {
                  setStep('email');
                  setError('');
                }}
              />
            )}

            {/* ── ETAPA 3: senha e dados extras ── */}
            {step === 'password' && (
              <PasswordStep
                email={email}
                password={password}
                setPassword={setPassword}
                confirm={confirm}
                setConfirm={setConfirm}
                phone={phone}
                setPhone={setPhone}
                cpf={cpf}
                setCpf={setCpf}
                lgpd={lgpd}
                setLgpd={setLgpd}
                showPass={showPass}
                setShowPass={setShowPass}
                error={error}
                loading={loading}
                fieldErrors={fieldErrors}
                setFieldError={setFieldError}
                blurValidate={blurValidate}
                handleRegister={handleRegister}
              />
            )}

            {/* ── DONE ── */}
            {step === 'done' && (
              <div role="status" className="py-10 text-center">
                <AuthStatusIcon tone="success" />
                <h2 className="font-display mb-2 text-2xl text-ink">Conta criada!</h2>
                <p className="text-[14px] text-mid">
                  Boas-vindas{name ? `, ${name.split(' ')[0]}` : ''}! Redirecionando…
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="bg-paper flex min-h-screen items-center justify-center">
          <span className="spinner-dark" />
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
