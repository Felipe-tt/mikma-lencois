'use client';
import Link from 'next/link';
import { useState } from 'react';

import { requestGuestAccess } from '@/lib/auth/guestAccess.client';
import { setReturnTo } from '@/lib/auth/returnTo';
import { userMessage } from '@/lib/platform/userMessage';

/**
 * Pedido que não abre neste aparelho: sem sessão, ou com outra sessão. Quem
 * tem conta entra; quem comprou sem cadastro recebe no e-mail da compra o
 * link que abre o pedido aqui (antes só havia o login, e o convidado não tem
 * senha).
 */
export function GuestOrderAccess({
  orderId,
  signedIn,
  error,
}: {
  orderId: string;
  signedIn: boolean;
  error?: string | null;
}) {
  const [state, setState] = useState<'idle' | 'sending'>('idle');
  const [sendError, setSendError] = useState('');
  const [sent, setSent] = useState(false);

  async function send() {
    setState('sending');
    setSendError('');
    try {
      await requestGuestAccess(orderId);
      setSent(true);
      setState('idle');
    } catch (err) {
      setSendError(userMessage(err, 'Não deu para enviar o link. Tente de novo.'));
      setState('idle');
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <div className="border flex flex-col items-center rounded-3xl border-dashed border-mist-d px-6 py-16 text-center sm:py-20">
        <p className="font-display mb-2 text-2xl font-normal text-ink">
          {signedIn ? 'Pedido não encontrado' : 'Abra o seu pedido'}
        </p>
        <p className="mb-6 max-w-[38ch] text-[14px] leading-relaxed text-mid">
          {signedIn ? 'Este pedido não está na conta aberta neste aparelho.' : 'Entre na sua conta para ver o pedido.'}{' '}
          Comprou sem cadastro? Mandamos um link de acesso para o e-mail usado na compra.
        </p>
        {error && (
          <p role="alert" className="mb-5 max-w-[40ch] text-[13px] leading-relaxed text-red-600">
            {error}
          </p>
        )}
        {sent && state === 'idle' && !sendError && (
          <p
            role="status"
            className="mb-5 max-w-[40ch] rounded-2xl bg-warm/70 px-5 py-3.5 text-[13.5px] leading-relaxed text-ink"
          >
            Se o pedido foi feito sem cadastro, o link chegou no e-mail da compra. Ele vale por 24 horas. Não achou?
            Veja no spam.
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3">
          {signedIn ? (
            <Link href="/conta/pedidos" className="btn-primary text-[13px]">
              Meus pedidos
            </Link>
          ) : (
            <Link href="/entrar" onClick={() => setReturnTo(`/pedidos/${orderId}`)} className="btn-primary text-[13px]">
              Entrar na conta
            </Link>
          )}
          <button type="button" onClick={send} disabled={state === 'sending'} className="btn-outline text-[13px]">
            {state === 'sending' ? 'Enviando…' : sent ? 'Enviar de novo' : 'Receber link por e-mail'}
          </button>
        </div>
        {sendError && (
          <p role="alert" className="mt-3 text-[12.5px] text-red-600">
            {sendError}
          </p>
        )}
      </div>
    </div>
  );
}
