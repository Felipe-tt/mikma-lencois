'use client';

import { createPortal } from 'react-dom';

import { IconCheck, IconKey } from '@/components/ui/Icon';

/**
 * Comemoração ao entrar: selo verde desenhando o check, ondas e barra até
 * abrir o painel. Vai direto no body: os ancestrais animados prenderiam o
 * "fixed" dentro do cartão.
 */
export function SuccessOverlay({ name, leaving }: { name: string; leaving: boolean }) {
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className={`${leaving ? 'mfa-leave' : 'mfa-fade-in'} fixed inset-0 z-50 flex items-center justify-center bg-paper/85 backdrop-blur-xl`}
    >
      <div className="relative flex flex-col items-center px-8 text-center">
        <div className="relative h-28 w-28">
          {[0, 1, 2].map(i => (
            <span
              key={i}
              aria-hidden
              className="mfa-ripple absolute inset-0 rounded-full border-2 border-emerald-500/50"
              style={{ animationDelay: `${200 + i * 450}ms`, animationIterationCount: 2 }}
            />
          ))}
          <span
            aria-hidden
            className="mfa-pop absolute -inset-6 rounded-full bg-emerald-400/25 blur-2xl"
            style={{ animationDelay: '150ms' }}
          />
          <span className="mfa-pop absolute inset-0 flex items-center justify-center rounded-full bg-gradient-to-b from-emerald-400 to-emerald-600 shadow-[0_18px_40px_-12px_rgba(16,185,129,0.7)]">
            <svg
              viewBox="0 0 52 52"
              className="h-14 w-14"
              fill="none"
              stroke="white"
              strokeWidth={4.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path
                d="M14 27l8 8 16-17"
                className="mfa-draw"
                style={{ '--len': 40, animationDelay: '380ms' } as React.CSSProperties}
              />
            </svg>
          </span>
        </div>

        <p
          className="font-display mfa-rise mt-7 text-[30px] leading-tight text-ink"
          style={{ animationDelay: '450ms' }}
        >
          Tudo certo{name ? `, ${name}` : ''}!
        </p>
        <p className="mfa-rise mt-1.5 text-[15px] text-mid sm:text-[13.5px]" style={{ animationDelay: '550ms' }}>
          Sua conta está protegida. Abrindo o painel…
        </p>
        <div
          className="mfa-rise mt-6 h-1.5 w-48 overflow-hidden rounded-full bg-mist"
          style={{ animationDelay: '600ms' }}
        >
          <span
            className="mfa-fill block h-full origin-left rounded-full bg-gradient-to-r from-emerald-500 to-clay"
            style={{ animationDelay: '650ms' }}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Ilustração da passkey: celular com a chave na tela, ondas, órbita e
 * brilhos. Esperando o aparelho, as ondas aceleram; ao entrar, a chave vira
 * o selo verde. Só usa as cores do tema, então acompanha o claro e o escuro.
 */
export function PasskeyArt({ busy, success }: { busy: boolean; success: boolean }) {
  return (
    <div
      aria-hidden
      className="mfa-rise relative mx-auto my-6 h-[176px] w-[210px] lg:my-8 lg:h-[210px] lg:w-[250px]"
      style={{ animationDelay: '150ms' }}
    >
      {/* halo + ondas */}
      <div className="absolute top-1/2 left-1/2 -mt-[75px] -ml-[75px] h-[150px] w-[150px] lg:-mt-[90px] lg:-ml-[90px] lg:h-[180px] lg:w-[180px]">
        <span className="absolute inset-0 rounded-full bg-clay/[0.07]" />
        <span className="absolute inset-[18%] rounded-full bg-clay/[0.08]" />
        {[0, 1].map(i => (
          <span
            key={i}
            className={`border mfa-ripple absolute inset-[10%] rounded-full ${success ? 'border-emerald-500/40' : 'border-clay/30'} ${busy ? 'mfa-ripple-fast' : ''}`}
            style={{ animationDelay: `${i * (busy ? 700 : 1600)}ms` }}
          />
        ))}
      </div>

      {/* órbitas com pontos */}
      <div className="border mfa-orbit absolute top-1/2 left-1/2 -mt-[95px] -ml-[95px] h-[190px] w-[190px] rounded-full border-dashed border-clay/15 lg:-mt-[113px] lg:-ml-[113px] lg:h-[226px] lg:w-[226px]">
        <span className="absolute -top-1 left-1/2 -ml-1 h-2 w-2 rounded-full bg-clay/70" />
        <span className="absolute -bottom-[3px] left-[30%] h-1.5 w-1.5 rounded-full bg-clay-l/70" />
      </div>
      <div className="mfa-orbit-r absolute top-1/2 left-1/2 -mt-[66px] -ml-[66px] h-[132px] w-[132px] lg:-mt-[78px] lg:-ml-[78px] lg:h-[156px] lg:w-[156px]">
        <span className="absolute top-1/2 -right-1 -mt-1 h-2 w-2 rounded-full bg-emerald-500/60" />
      </div>

      {/* brilhos */}
      {[
        { c: 'left-[8%] top-[18%] w-4 h-4', d: '0s' },
        { c: 'right-[6%] bottom-[16%] w-3 h-3', d: '-1.1s' },
        { c: 'right-[14%] top-[8%] w-2.5 h-2.5', d: '-1.8s' },
        { c: 'left-[14%] bottom-[10%] w-2 h-2', d: '-0.6s' },
      ].map(s => (
        <svg
          key={s.c}
          viewBox="0 0 16 16"
          className={`mfa-twinkle absolute ${s.c} text-clay-l`}
          style={{ animationDelay: s.d }}
        >
          <path d="M8 0l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" fill="currentColor" />
        </svg>
      ))}

      {/* celular */}
      <div className="absolute top-1/2 left-1/2 -mt-[75px] -ml-[43px] h-[150px] w-[86px] lg:-mt-[88px] lg:-ml-[50px] lg:h-[176px] lg:w-[100px]">
        <div className="mfa-float relative h-full w-full">
          <div className="bg-paper relative h-full w-full rounded-[22px] p-[5px] shadow-[0_18px_40px_-14px_rgba(40,20,5,0.45)] ring-1 ring-ink/10">
            <div className="relative flex h-full w-full flex-col items-center overflow-hidden rounded-[17px] bg-gradient-to-b from-warm to-paper">
              <span className="mt-2 h-[5px] w-7 rounded-full bg-ink/80" />
              <span
                className={`relative mt-6 flex h-11 w-11 items-center justify-center rounded-2xl text-white transition-[background-color,box-shadow,scale] duration-500 lg:mt-8 lg:h-12 lg:w-12 ${
                  success
                    ? 'scale-110 bg-emerald-500 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.8)]'
                    : 'mfa-glow bg-clay'
                } ${busy ? 'animate-pulse' : ''}`}
              >
                {success ? (
                  <IconCheck size={24} strokeWidth={2.8} className="mfa-pop" />
                ) : (
                  <IconKey size={22} strokeWidth={2} />
                )}
              </span>
              <span className="mt-4 h-[5px] w-12 rounded-full bg-mist" />
              <span className="mt-1.5 h-[5px] w-8 rounded-full bg-mist/70" />
              {/* reflexo passando na tela */}
              <span
                className="mfa-shine absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                style={{ animationDelay: '1.2s' }}
              />
            </div>
          </div>
          {/* selo de ok */}
          <span
            className="mfa-pop absolute top-5 -right-4 flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg ring-4 ring-paper"
            style={{ animationDelay: '700ms' }}
          >
            <IconCheck size={17} strokeWidth={3} />
          </span>
        </div>
      </div>
    </div>
  );
}
