import { IconAlert, IconShield } from '@/components/ui/Icon';

const RING = 'border mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full';

/**
 * Ícone redondo do topo das telas de status do login e do cadastro
 * (e-mail confirmado, link inválido, tentativa bloqueada...).
 */
export function AuthStatusIcon({ tone }: { tone: 'success' | 'error' | 'shield' }) {
  if (tone === 'success') {
    return (
      <div className={`${RING} border-green-100 bg-green-50`}>
        <svg
          aria-hidden="true"
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-green-500"
        >
          <path d="M22 11.08V12a10 10 0 11-5.93-9.14" />
          <polyline points="22 4 12 14.01 9 11.01" />
        </svg>
      </div>
    );
  }
  if (tone === 'error') {
    return (
      <div className={`${RING} border-red-100 bg-red-50`}>
        <IconAlert size={40} strokeWidth={1.5} className="text-red-500" />
      </div>
    );
  }
  return (
    <div className={`${RING} border-mist bg-warm`}>
      <IconShield size={36} strokeWidth={1.5} className="text-clay" />
    </div>
  );
}
