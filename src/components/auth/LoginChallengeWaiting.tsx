/**
 * Cartão "Confirme por e-mail" enquanto o login espera o clique no link
 * (o andamento vem de useLoginChallengePoll). Usado no AuthModal e em /entrar.
 */
export function LoginChallengeWaiting({ email, onCancel }: { email: string; onCancel: () => void }) {
  return (
    <div className="border border-mist animate-fade-in rounded-2xl bg-warm px-6 py-8 text-center">
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-clay/10">
        <svg
          aria-hidden="true"
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-clay"
        >
          <path d="M22 6l-10 7L2 6" />
          <rect x="2" y="4" width="20" height="16" rx="2" />
        </svg>
      </div>
      <p className="font-display mb-1 text-xl text-ink">Confirme por e-mail</p>
      <p className="mb-6 text-sm leading-relaxed text-mid">
        Por segurança, enviamos um link de confirmação para <strong className="break-all text-ink">{email}</strong>.
        Clique nele: esta tela continua sozinha assim que você confirmar.
      </p>
      <div role="status" className="mb-2 flex items-center justify-center gap-2 text-xs text-faint">
        <span className="spinner-dark" style={{ width: 14, height: 14 }} aria-hidden="true" />
        Aguardando confirmação…
      </div>
      <p className="mb-2 text-xs text-faint">Não chegou? Veja o spam ou a aba Promoções.</p>
      <button
        type="button"
        onClick={onCancel}
        className="inline-flex min-h-11 items-center px-3 text-sm font-medium text-clay hover:underline"
      >
        Cancelar e voltar
      </button>
    </div>
  );
}
