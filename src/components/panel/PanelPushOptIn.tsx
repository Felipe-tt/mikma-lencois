'use client';

import { useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { enablePush, getPushPermissionState, pushOffAfterLogout } from '@/lib/firebase/messaging.client';
import { useClientValue } from '@/lib/hooks/useClientOnly';
import { readLocal, writeLocal } from '@/lib/platform/safeStorage';

const DISMISS_KEY = 'mikma_push_dismissed_at';
const DISMISS_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000; // some por 30 dias se ignorado

/** Ainda não decidiu sobre notificações e não pediu "agora não" há pouco. */
function shouldOffer() {
  const state = getPushPermissionState();
  // Concedida, mas desligada ao sair da conta: oferece de novo.
  const offAfterLogout = state === 'granted' && pushOffAfterLogout();
  if (state !== 'default' && !offAfterLogout) return false; // já concedeu, já negou, ou não suportado
  const dismissedAt = Number(readLocal(DISMISS_KEY) ?? 0);
  return !(dismissedAt && Date.now() - dismissedAt < DISMISS_SNOOZE_MS);
}

export function PanelPushOptIn() {
  const { user } = useAuth();
  const offer = useClientValue(shouldOffer, false);
  const [hidden, setHidden] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');

  // Depois de clicar em Ativar a permissão muda: a faixa fica até o fim.
  const visible = !hidden && (offer || status !== 'idle');
  if (!visible || !user) return null;

  async function handleEnable() {
    setStatus('loading');
    const result = await enablePush(user!.getIdToken);
    if (result.ok) {
      setStatus('done');
      setTimeout(() => setHidden(true), 1800);
    } else {
      setStatus('error');
    }
  }

  function handleDismiss() {
    writeLocal(DISMISS_KEY, String(Date.now()));
    setHidden(true);
  }

  // Uma linha só: antes era um cartão alto com texto longo.
  return (
    <div
      data-no-print
      className="bg-white border border-mist mb-6 flex items-center gap-3 rounded-xl px-4 py-2.5 dark:bg-warm"
    >
      <svg
        aria-hidden="true"
        className="hidden shrink-0 min-[360px]:block"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="#C4714A"
        strokeWidth="2"
      >
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      <p className="min-w-0 flex-1 text-[15px] leading-snug text-mid sm:text-[12.5px]">
        {status === 'error' ? (
          <span className="text-red-600">Não foi possível ativar. Tente de novo.</span>
        ) : (
          'Avisar no celular quando chegar pedido'
        )}
      </p>
      <button
        onClick={handleEnable}
        disabled={status === 'loading' || status === 'done'}
        className="min-h-12 shrink-0 rounded-full bg-clay px-4 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-clay-d active:scale-[0.97] disabled:opacity-60 sm:min-h-9 sm:px-3.5 sm:text-[12px]"
      >
        {status === 'done' ? 'Ativado ✓' : status === 'loading' ? 'Ativando…' : 'Ativar'}
      </button>
      {/* "Agora não" virou um X: no celular o texto quebrava em três linhas. */}
      <button
        onClick={handleDismiss}
        aria-label="Agora não"
        title="Agora não"
        className="-mr-3 flex size-12 shrink-0 items-center justify-center rounded-full text-faint hover:bg-warm hover:text-mid sm:-mr-2 sm:size-9"
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
