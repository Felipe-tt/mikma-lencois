'use client';

import { useEffect, useState } from 'react';

import { useAuth } from '@/components/providers/AuthContext';
import { BusyLabel } from '@/components/ui/BusyLabel';
import { Card } from '@/components/ui/Card';
import { IconBell } from '@/components/ui/Icon';
import { enablePush, getPushPermissionState, keepPush, pushOffAfterLogout } from '@/lib/firebase/messaging.client';
import { useClientValue } from '@/lib/hooks/useClientOnly';

type PushState = 'on' | 'checking' | 'failed' | 'off' | 'blocked' | 'unsupported' | 'unknown';

function readPushState(): PushState {
  const p = getPushPermissionState();
  if (p === 'unsupported') return 'unsupported';
  if (p === 'denied') return 'blocked';
  if (p === 'granted' && !pushOffAfterLogout()) return 'checking';
  return 'off';
}

/**
 * Aviso de pedido novo neste celular. Antes só aparecia uma faixa no Início,
 * e quem tocava no X não achava mais onde ligar por 30 dias.
 */
export function NotificationsCard() {
  const { user } = useAuth();
  const initial = useClientValue(readPushState, 'unknown');
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = state ?? initial;

  // "Ligado" só depois de o servidor confirmar: com a permissão dada e o
  // cadastro perdido, a tela dizia ligado e nenhum aviso chegava.
  const getIdToken = user?.getIdToken;
  useEffect(() => {
    if (initial !== 'checking' || !getIdToken) return;
    let alive = true;
    void keepPush(getIdToken).then(health => {
      if (alive) setState(s => s ?? health);
    });
    return () => {
      alive = false;
    };
  }, [initial, getIdToken]);

  async function turnOn() {
    if (!user || busy) return;
    setBusy(true);
    setError('');
    const result = await enablePush(() => user.getIdToken());
    setBusy(false);
    if (result.ok) setState('on');
    else if (result.reason === 'permission_denied') setState(getPushPermissionState() === 'denied' ? 'blocked' : 'off');
    else if (result.reason === 'unsupported') setState('unsupported');
    else setError('Não deu para ligar agora. Confira a internet e tente de novo.');
  }

  const text: Record<PushState, string> = {
    on: 'Ligado: este aparelho avisa quando chega pedido novo.',
    checking: 'Conferindo se este aparelho está avisando…',
    failed: 'Este aparelho não está recebendo os avisos agora. Confira a internet e ligue de novo.',
    off: 'Desligado neste aparelho. Ligue para saber de cada pedido novo sem abrir o painel.',
    blocked:
      'O navegador está bloqueando os avisos do site. Para ligar, toque no símbolo ao lado do endereço do site, entre em Permissões e permita as notificações.',
    unsupported: 'Este navegador não mostra avisos. Tente pelo Chrome ou pelo navegador padrão do celular.',
    unknown: '',
  };

  return (
    <Card
      variant="painel"
      icon={IconBell}
      title="Aviso de pedido no celular"
      desc="Vale só para o aparelho que você está usando agora. Cada celular ou computador liga o seu."
    >
      <p
        role="status"
        className={`min-h-6 text-[15px] leading-snug sm:text-[14px] ${now === 'on' ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-ink'}`}
      >
        {text[now]}
      </p>
      {error && (
        <p role="alert" className="text-[15px] leading-snug font-semibold text-red-700 sm:text-[14px]">
          {error}
        </p>
      )}
      {(now === 'off' || now === 'failed') && (
        <button
          type="button"
          onClick={turnOn}
          aria-busy={busy || undefined}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper transition-[background-color,transform] duration-150 hover:bg-ink/85 active:scale-[0.98] sm:w-auto"
        >
          <BusyLabel busy={busy} idle="Ligar aviso neste aparelho" busyText="Ligando…" spinner="light" />
        </button>
      )}
    </Card>
  );
}
