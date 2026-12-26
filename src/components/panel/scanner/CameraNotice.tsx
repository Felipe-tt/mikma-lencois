import { IconCamera } from '@/components/ui/Icon';

import type { CameraError } from './cameraError';

/** Câmera que não abriu: o porquê, Tentar de novo quando adianta. */
export function CameraErrorCard({ error }: { error: CameraError }) {
  return (
    <div className="border border-mist flex flex-col items-center gap-3 rounded-2xl border-dashed bg-warm px-6 py-8 text-center">
      <span className="bg-paper flex h-12 w-12 items-center justify-center rounded-full text-mid">
        <IconCamera size={20} />
      </span>
      <p className="max-w-xs text-[15px] leading-relaxed text-mid">{error.text}</p>
      {error.retry && (
        // Recarrega: a câmera só libera na página aberta do zero (ver
        // permissionsPolicy no proxy.ts).
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="border border-mist bg-paper min-h-12 rounded-full px-5 text-[15px] font-semibold text-ink transition-colors hover:bg-warm"
        >
          Tentar de novo
        </button>
      )}
    </div>
  );
}

/** Escuro com a luz apagada: diz o que fazer, em vez de a câmera só não ler. */
export function DarkHint({ hasTorch }: { hasTorch: boolean }) {
  return (
    <p className="absolute inset-x-6 top-16 rounded-xl bg-black/60 px-3 py-2 text-center text-[15px] font-semibold text-white backdrop-blur-sm sm:text-[14px]">
      {hasTorch ? 'Está escuro. Toque em Luz.' : 'Está escuro. Acenda a luz ou chegue perto da janela.'}
    </p>
  );
}
