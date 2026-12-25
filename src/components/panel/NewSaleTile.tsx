'use client';
import { IconBox } from '@/components/ui/Icon';
import { Thumb } from '@/components/ui/Thumb';
import { variantLabel } from '@/lib/catalog/variantLabel';

import type { InventoryItem } from './NewSaleSheet';

// Borda da foto: vermelha marcando venda, verde marcando chegada.
function tileBorder(delta: number): string {
  if (delta < 0) return 'border-red-500';
  if (delta > 0) return 'border-emerald-500';
  return 'border-mist';
}

/** Uma foto da grade: toque soma 1 peça (venda ou chegada, pelo modo). */
export function SaleTile({
  item,
  delta,
  image,
  onTap,
}: {
  item: InventoryItem;
  delta: number;
  image: string | undefined;
  onTap: () => void;
}) {
  const avail = item.quantity - item.reserved;
  return (
    <div className="flex flex-col gap-1">
      {/* Nome inteiro em até 2 linhas (cortado em uma, "Lençol Casal Ma…"
          não dizia qual era). Altura de 2 linhas sempre: as fotos
          da mesma fileira ficam alinhadas. */}
      <p
        title={item.productName}
        className="line-clamp-2 min-h-[2.5em] px-0.5 text-[15px] leading-tight font-semibold break-words text-ink sm:text-[13px]"
      >
        {item.productName}
      </p>
      <button
        type="button"
        onClick={onTap}
        aria-label={`${item.productName}, ${variantLabel(item.variant)}: ${avail.toLocaleString('pt-BR')} em estoque`}
        className={`relative aspect-square overflow-hidden rounded-2xl border-2 transition-colors ${tileBorder(delta)}`}
      >
        {image ? (
          <Thumb src={image} sizes="(min-width: 640px) 25vw, 50vw" />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-warm">
            <IconBox size={26} className="text-[#D8CDBE]" />
          </span>
        )}
        {/* span e não div/p: dentro de <button> só cabe conteúdo de frase. */}
        <span className="absolute inset-x-0 bottom-0 block bg-gradient-to-t from-black/80 to-transparent px-1.5 pt-4 pb-1.5 text-left">
          <span className="block text-[15px] leading-tight font-bold text-white sm:text-[13px]">
            {/* Estoque baixo em destaque */}
            <span
              className={
                avail <= item.lowStockThreshold ? 'inline-block rounded-sm bg-amber-700 px-1.5 text-white' : undefined
              }
            >
              {avail.toLocaleString('pt-BR')} em estoque
            </span>
          </span>
        </span>
        {delta !== 0 && (
          <>
            <span
              className={`absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full text-[13px] leading-none font-bold text-white sm:text-[12px] ${delta < 0 ? 'bg-red-600' : 'bg-emerald-500'}`}
            >
              {delta < 0 ? '×' : '✓'}
            </span>
            <span
              className={`absolute top-1 left-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[13px] leading-none font-bold text-white sm:text-[12px] ${delta < 0 ? 'bg-red-600' : 'bg-emerald-500'}`}
            >
              {delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`}
            </span>
          </>
        )}
      </button>
      {/* Variação embaixo da foto, inteira: em cima dela, cortada
          numa linha, "Único · Malha · Az…" não dizia qual era. */}
      <p className="px-0.5 text-[15px] leading-snug break-words text-mid sm:text-[13px]">
        {variantLabel(item.variant)}
      </p>
    </div>
  );
}
