'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { BrandLogo } from '@/components/BrandLogo';
import { TotpSetup } from '@/components/panel/TotpSetup';
import { useAuth } from '@/components/providers/AuthContext';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconKey,
  IconLock,
  IconLogOut,
  IconMobile,
  IconShield,
} from '@/components/ui/Icon';
import {
  createPasskey,
  passkeyCancelled,
  passkeyErrorText,
  passkeySupported,
  signInWithPasskey,
} from '@/lib/auth/passkey.client';
import { auth } from '@/lib/firebase/client';
import { callApi } from '@/lib/platform/callApi';

import { SuccessOverlay, PasskeyArt } from './StaffMfaArt';

const noopSubscribe = () => () => {};

/** Quanto tempo a comemoração fica na tela antes de abrir o painel. */
const CELEBRATE_MS = 2200;
const LEAVE_MS = 450;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Tela obrigatória do painel para quem é da equipe e entrou só com senha
 * ou Google: antes de ver qualquer coisa, cria uma passkey (ou liga o app
 * autenticador) e entra com ela. Vale para vendedor novo também, sem
 * ninguém precisar avisar. O servidor e as regras do banco exigem o mesmo.
 *
 * onHold: segura a tela montada enquanto comemora a entrada (o PainelGuard
 * trocaria pelo painel assim que o token novo chega).
 */
export function StaffMfaGate({ onHold }: { onHold?: (hold: boolean) => void } = {}) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const supported = useSyncExternalStore(noopSubscribe, passkeySupported, () => false);
  const [hasPasskey, setHasPasskey] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorCount, setErrorCount] = useState(0);
  const [useApp, setUseApp] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'success' | 'leaving'>('idle');

  useEffect(() => {
    let alive = true;
    callApi<{ passkeys: unknown[] }>('/api/auth/passkey')
      .then(({ res, data }) => {
        if (alive) setHasPasskey(res.ok && (data.passkeys ?? []).length > 0);
      })
      .catch(() => {
        if (alive) setHasPasskey(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      onHold?.(false);
      if (!passkeyCancelled(err)) {
        setError(passkeyErrorText(err));
        setErrorCount(c => c + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  // Entrar com a passkey troca a sessão por uma com a segunda etapa. A tela
  // fica montada para a comemoração e só então o painel aparece.
  async function enter() {
    onHold?.(true);
    await signInWithPasskey();
    setPhase('success');
    await wait(CELEBRATE_MS);
    setPhase('leaving');
    await wait(LEAVE_MS);
    onHold?.(false);
  }
  const enterWithPasskey = () => run(enter);
  const createAndEnter = () =>
    run(async () => {
      const u = auth.currentUser;
      if (!u) return;
      await createPasskey(await u.getIdToken());
      await enter();
    });

  // App autenticador recém-ligado só vale num login novo (senha + código).
  async function reloginWithCode() {
    await logout();
    router.push('/entrar');
  }

  const email = user?.email ?? '';
  const firstName = (user?.displayName ?? '').trim().split(/\s+/)[0];
  const success = phase !== 'idle';
  const steps = [
    hasPasskey ? 'Toque em entrar com a passkey' : 'Toque em criar passkey',
    'Desbloqueie o aparelho como sempre faz',
    'Pronto, o painel abre',
  ];
  // Passo atual: 0 antes de tocar, 1 enquanto espera o aparelho, 3 ao entrar.
  const current = success ? 3 : busy ? 1 : 0;
  const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

  return (
    <div
      className={`painel-scope relative flex min-h-dvh items-center justify-center overflow-hidden bg-warm px-4 py-8 sm:py-12 ${phase === 'leaving' ? 'mfa-leave' : ''}`}
    >
      {/* Fundo: brilhos do accent que flutuam devagar */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div
          className="mfa-drift absolute -top-48 -left-32 h-[560px] w-[560px] rounded-full opacity-[0.18] blur-3xl"
          style={{ background: 'radial-gradient(circle, rgb(var(--c-clay)), transparent 65%)' }}
        />
        <div
          className="mfa-drift absolute -right-40 -bottom-56 h-[620px] w-[620px] rounded-full opacity-[0.12] blur-3xl"
          style={{
            background: 'radial-gradient(circle, rgb(var(--c-clay-l)), transparent 65%)',
            animationDelay: '-9s',
          }}
        />
      </div>

      <div className="mfa-rise relative w-full max-w-[440px] lg:max-w-[940px]">
        <div className="mfa-border rounded-[30px] p-[1.5px] shadow-[0_30px_80px_-30px_rgba(40,20,5,0.4)]">
          <div className="bg-paper relative overflow-hidden rounded-[28.5px] lg:grid lg:grid-cols-[1fr_1.05fr]">
            {/* ── Lado da marca: ilustração e título ── */}
            <div className="relative overflow-hidden bg-gradient-to-b from-clay/[0.13] via-clay/[0.05] to-transparent px-6 pt-7 pb-6 sm:px-8 lg:flex lg:flex-col lg:justify-between lg:border-r lg:border-mist/70 lg:bg-gradient-to-br lg:from-clay/[0.16] lg:via-clay/[0.07] lg:to-warm/40 lg:p-10">
              <div className="mfa-rise flex items-center justify-between" style={delay(80)}>
                <BrandLogo alt="Mikma" className="h-7 w-auto object-contain" priority />
                <span className="inline-flex items-center gap-1.5 rounded-full bg-paper/80 px-2.5 py-1 text-[13px] font-semibold text-clay ring-1 ring-clay/20 backdrop-blur-sm sm:text-[12px]">
                  <IconShield size={11} strokeWidth={2.2} /> Equipe
                </span>
              </div>

              <PasskeyArt busy={busy} success={success} />

              <div className="text-center lg:text-left">
                <p className="mfa-rise text-[13px] font-semibold text-clay sm:text-[12px]" style={delay(220)}>
                  Último passo para entrar
                </p>
                <h1
                  className="font-display mfa-rise mt-2 text-[28px] leading-[1.1] text-balance text-ink sm:text-[32px]"
                  style={delay(280)}
                >
                  {useApp
                    ? 'Ligue o app autenticador'
                    : hasPasskey
                      ? 'Entre com sua passkey'
                      : 'Crie sua passkey de acesso'}
                </h1>
                <p
                  className="mfa-rise mt-3 text-[15px] leading-relaxed text-pretty text-mid sm:text-[13.5px] lg:max-w-[34ch]"
                  style={delay(340)}
                >
                  {useApp
                    ? 'Um código novo a cada 30 segundos no seu celular. Mesmo que alguém descubra sua senha, não entra no painel.'
                    : 'Uma chave guardada no seu aparelho, liberada só por você. Mesmo que alguém descubra sua senha, não entra no painel.'}
                </p>
              </div>
            </div>

            {/* ── Lado da ação ── */}
            <div className="flex flex-col">
              <div className="flex-1 px-6 pt-2 pb-7 sm:px-8 lg:px-10 lg:pt-10">
                {/* Progresso: a senha já foi, falta a passkey */}
                <ol
                  aria-label="Etapas do acesso"
                  className="mfa-rise flex items-center gap-2 text-[13px] font-semibold sm:text-[12px]"
                  style={delay(300)}
                >
                  <li className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15">
                      <IconCheck size={11} strokeWidth={3} />
                    </span>
                    Senha
                  </li>
                  <li aria-hidden className="relative h-[2px] flex-1 overflow-hidden rounded-full bg-mist">
                    <span
                      className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 to-clay transition-[width] duration-700 ease-out ${success ? 'w-full' : busy ? 'w-2/3' : 'w-1/3'}`}
                    />
                  </li>
                  <li aria-current="step" className="inline-flex items-center gap-1.5 text-ink">
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full transition-colors duration-500 ${success ? 'bg-emerald-500 text-white' : 'bg-clay text-paper'}`}
                    >
                      {success ? <IconCheck size={11} strokeWidth={3} /> : <IconKey size={11} strokeWidth={2.4} />}
                    </span>
                    Passkey
                  </li>
                </ol>

                {!useApp ? (
                  <>
                    <p className="mfa-rise mt-7 text-[13px] font-semibold text-faint sm:text-[12px]" style={delay(380)}>
                      Como funciona
                    </p>
                    <ol className="relative mt-3">
                      {steps.map((step, i) => {
                        const done = i < current || (i === 2 && success);
                        const active = i === current && !success;
                        return (
                          <li
                            key={i}
                            className="mfa-rise relative flex gap-3.5 pb-4 last:pb-0"
                            style={delay(440 + i * 90)}
                          >
                            {i < steps.length - 1 && (
                              <span
                                aria-hidden
                                className="absolute top-7 bottom-0.5 left-[13px] w-px overflow-hidden bg-mist"
                              >
                                <span
                                  className={`absolute inset-x-0 top-0 bg-clay transition-[height] duration-500 ${done ? 'h-full' : 'h-0'}`}
                                />
                              </span>
                            )}
                            <span
                              className={`relative z-[1] flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full text-[13px] font-semibold transition-[background-color,color,box-shadow,scale] duration-300 sm:text-[12px] ${
                                done
                                  ? 'scale-105 bg-emerald-500 text-white ring-0'
                                  : active
                                    ? 'mfa-active bg-clay text-paper'
                                    : 'bg-paper text-clay shadow-card ring-1 ring-clay/25'
                              }`}
                            >
                              {done ? <IconCheck size={13} strokeWidth={2.8} /> : i + 1}
                            </span>
                            <span
                              className={`pt-[4px] text-[15px] leading-snug transition-colors duration-300 sm:text-[13.5px] ${active ? 'font-medium text-ink' : done ? 'text-mid' : 'text-ink'}`}
                            >
                              {step}
                            </span>
                          </li>
                        );
                      })}
                    </ol>

                    <div className="mfa-rise mt-7" style={delay(720)}>
                      {hasPasskey === null ? (
                        <div className="h-[52px] animate-pulse rounded-2xl bg-warm/70" />
                      ) : !supported ? (
                        <p className="border rounded-2xl border-amber-300/60 bg-amber-50 px-4 py-3 text-[15px] text-amber-800 sm:text-[13px] dark:bg-amber-500/10 dark:text-amber-300">
                          Este navegador não cria passkey. Use o app autenticador abaixo ou abra o painel em outro
                          navegador.
                        </p>
                      ) : (
                        <>
                          <button
                            onClick={hasPasskey ? enterWithPasskey : createAndEnter}
                            disabled={busy || success}
                            className="mfa-glow group relative flex h-[54px] w-full items-center justify-center gap-2.5 overflow-hidden rounded-2xl bg-clay text-[15px] font-semibold text-paper transition-[transform,background-color]
                              duration-200 hover:-translate-y-px hover:bg-clay-d active:translate-y-0 active:scale-[0.985] disabled:cursor-wait sm:text-[14.5px]"
                          >
                            <span
                              aria-hidden
                              className="absolute inset-0 bg-gradient-to-b from-white/[0.16] to-transparent"
                            />
                            <span
                              aria-hidden
                              className="mfa-shine absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent"
                            />
                            {busy ? (
                              <span className="relative flex items-center gap-2.5">
                                <span className="spinner" /> Desbloqueie o aparelho…
                              </span>
                            ) : (
                              <span className="relative flex items-center gap-2.5">
                                <IconKey size={18} strokeWidth={2} />
                                {hasPasskey ? 'Entrar com minha passkey' : 'Criar passkey e entrar'}
                                <IconArrowRight
                                  size={16}
                                  className="transition-transform duration-200 group-hover:translate-x-1"
                                />
                              </span>
                            )}
                          </button>
                          <p className="mt-3 text-center text-[13px] leading-relaxed text-faint sm:text-[12px]">
                            {hasPasskey
                              ? 'Sua passkey está em outro aparelho? Entre por ele, ou use o app autenticador.'
                              : 'Fica salva no iCloud, no Google ou no Windows Hello do seu aparelho.'}
                          </p>
                        </>
                      )}
                    </div>

                    <button
                      onClick={() => {
                        setUseApp(true);
                        setError('');
                      }}
                      disabled={busy || success}
                      className="border mfa-rise group mt-6 flex w-full items-center gap-3 rounded-2xl border-dashed border-mist-d/70 px-4 py-3 text-left transition-[background-color,border-color,opacity,translate] duration-200 hover:-translate-y-px hover:border-clay-l/50 hover:bg-warm/50 disabled:opacity-50"
                      style={delay(800)}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warm text-mid transition-[color,rotate] duration-300 group-hover:rotate-[-8deg] group-hover:text-clay">
                        <IconMobile size={17} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium text-ink sm:text-[13px]">
                          Prefiro um app autenticador
                        </span>
                        <span className="block text-[13px] text-faint sm:text-[12px]">
                          Código de 6 dígitos a cada login
                        </span>
                      </span>
                      <IconArrowRight size={15} className="text-faint transition-transform group-hover:translate-x-1" />
                    </button>
                  </>
                ) : (
                  <div className="mfa-fade-in mt-6">
                    <button
                      onClick={() => setUseApp(false)}
                      className="group -ml-1 inline-flex items-center gap-1.5 px-1 py-1 text-[15px] text-mid hover:text-ink sm:text-[13px]"
                    >
                      <IconArrowLeft size={15} className="transition-transform group-hover:-translate-x-0.5" /> Voltar
                      para passkey
                    </button>
                    <div className="mfa-rise mt-3" style={delay(60)}>
                      <TotpSetup bare onEnrolled={reloginWithCode} />
                    </div>
                    <p
                      className="mfa-rise mt-4 rounded-2xl bg-warm/70 px-4 py-3 text-[13px] leading-relaxed text-mid sm:text-[12px]"
                      style={delay(140)}
                    >
                      Depois de ligar o app, você entra de novo com a senha e o código, e o painel abre.
                    </p>
                  </div>
                )}

                {error && (
                  <p
                    key={errorCount}
                    role="alert"
                    className="border mfa-shake mt-4 flex items-start gap-2 rounded-2xl border-red-200 bg-red-50 px-4 py-3 text-[15px] font-medium text-red-700 sm:text-[12.5px] dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                  >
                    <span aria-hidden className="mt-px font-bold">
                      !
                    </span>
                    {error}
                  </p>
                )}
              </div>

              <div
                className="mfa-rise flex items-center justify-between gap-3 border-t border-mist/70 px-6 py-4 sm:px-8 lg:px-10"
                style={delay(860)}
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px] text-faint sm:text-[12px]">
                  <IconLock size={13} className="shrink-0" />
                  <span className="truncate">{email}</span>
                </span>
                <button
                  onClick={logout}
                  disabled={success}
                  className="group -my-2 inline-flex shrink-0 items-center gap-1.5 py-2 text-[15px] font-medium text-mid hover:text-ink sm:text-[12.5px]"
                >
                  <IconLogOut size={14} className="transition-transform group-hover:translate-x-0.5" /> Sair
                </button>
              </div>
            </div>

            {success && <SuccessOverlay name={firstName} leaving={phase === 'leaving'} />}
          </div>
        </div>
      </div>
    </div>
  );
}
