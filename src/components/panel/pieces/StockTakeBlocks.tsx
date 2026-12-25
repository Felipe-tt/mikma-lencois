'use client';

import { IconAlert, IconCheck, IconInfo } from '@/components/ui/Icon';
import type { Piece } from '@/lib/inventory/pieceCodes';

import { PieceRow } from './PiecesUi';
import { boxClass } from './styles';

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
