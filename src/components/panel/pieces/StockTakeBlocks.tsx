'use client';

import { IconAlert, IconCheck, IconInfo } from '@/components/ui/Icon';
import type { Piece } from '@/lib/inventory/pieceCodes';
import { plural } from '@/lib/shared/plural';
import { TIME_ZONE } from '@/lib/utils/format';

import { PieceRow } from './PiecesUi';
import { boxClass, primaryButton, secondaryButton, stepTitle } from './styles';

const BLOCK_TONES = {
  erro: { icone: IconAlert, cor: 'bg-red-600' },
  ok: { icone: IconCheck, cor: 'bg-emerald-600' },
  atencao: { icone: IconAlert, cor: 'bg-amber-500' },
  info: { icone: IconInfo, cor: 'bg-ink' },
} as const;

export function Block({
  tom,
  titulo,
  texto,
  children,
}: {
  tom: keyof typeof BLOCK_TONES;
  titulo: string;
  texto: string;
  children: React.ReactNode;
}) {
  const { icone: BlockIcon, cor } = BLOCK_TONES[tom];
  return (
    <section className={boxClass}>
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${cor}`}>
          <BlockIcon size={20} />
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[20px] leading-tight text-ink">{titulo}</h2>
          <p className="mt-1 text-[15px] leading-snug text-mid">{texto}</p>
        </div>
      </div>
      <div className="mt-2">{children}</div>
    </section>
  );
}

export function PieceList({ pecas, detalhe }: { pecas: Piece[]; detalhe?: (p: Piece) => string }) {
  return (
    <ul className="max-h-80 divide-y divide-mist overflow-y-auto">
      {pecas.map(p => (
        <PieceRow key={p.codigo} peca={p} detalhe={detalhe?.(p)} />
      ))}
    </ul>
  );
}

/** Contagem guardada de outro dia: continuar sem perguntar contava como lida a peça que já sumiu. */
export function OldDraft({
  count,
  at,
  onRestart,
  onKeep,
}: {
  count: number;
  at?: number;
  onRestart: () => void;
  onKeep: () => void;
}) {
  const day = at
    ? ` de ${new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE })}`
    : ' antiga';
  return (
    <section className={boxClass}>
      <h2 className={stepTitle}>Tem uma contagem{day} guardada</h2>
      <p className="mt-2 text-[15.5px] text-mid">
        {plural(count, 'etiqueta bipada', 'etiquetas bipadas')}. Para saber o que tem na loja hoje, comece outra.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={onRestart} className={`${primaryButton} flex-1`}>
          Começar outra
        </button>
        <button type="button" onClick={onKeep} className={secondaryButton}>
          Continuar a antiga
        </button>
      </div>
    </section>
  );
}
