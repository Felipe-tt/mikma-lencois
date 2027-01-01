'use client';

import { IconAlert, IconCheck, IconInfo } from '@/components/ui/Icon';
import type { Piece } from '@/lib/inventory/pieceCodes';
import { plural } from '@/lib/shared/plural';
import { TIME_ZONE } from '@/lib/utils/format';

import { PieceRow, ProductPhoto, SizeBadge, variantParts } from './PiecesUi';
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

/** Peças no estoque que ainda não têm etiqueta, com o atalho para etiquetar. */
export function Unlabeled({
  items,
  onEtiquetar,
}: {
  items: Array<{ sku: string; produto: string; variacao: string; quantidade: number }>;
  onEtiquetar: (sku: string, quantity: number) => void;
}) {
  return (
    <Block tom="info" titulo="Ainda sem etiqueta" texto="Faltam etiquetas nestas peças.">
      <ul className="divide-y divide-mist">
        {items.map(s => {
          const { tamanho, resto } = variantParts(s.variacao);
          return (
            <li key={s.sku} className="flex items-center gap-3 py-3">
              <ProductPhoto productId={s.sku.slice(0, s.sku.lastIndexOf('_'))} nome={s.produto} detalhe={s.variacao} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 block text-[15.5px] leading-tight font-semibold text-ink">
                  {s.produto}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[15px] text-mid sm:text-[13.5px]">
                  <SizeBadge tamanho={tamanho} />
                  {resto}
                </span>
                <span className="mt-0.5 block text-[15px] font-semibold text-ink sm:text-[13.5px]">
                  {plural(s.quantidade, 'sem etiqueta', 'sem etiqueta')}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onEtiquetar(s.sku, s.quantidade)}
                className="inline-flex h-12 shrink-0 items-center rounded-full bg-ink px-4 text-[15px] font-semibold text-paper active:scale-[.97]"
              >
                Etiquetar
              </button>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}
