'use client';

import { doc, getDoc } from 'firebase/firestore';
import { useEffect, useState } from 'react';

import { variantLabel } from '@/lib/catalog/variantLabel';
import { db } from '@/lib/firebase/db';

interface PillowcaseInfo {
  name: string;
  image?: string;
  variant?: { size?: string; fabric?: string; color?: string; colorName?: string };
}

/**
 * A fronha que o cliente escolheu no lugar da que vem no jogo: foto, nome,
 * estampa/cor, quantas fronhas separar e o código (SKU) do estoque. Antes
 * só aparecia "Fronha trocada: Fronhas Estampado", e com várias estampas
 * de mesmo nome não dava para saber qual embalar.
 */
export function SwappedPillowcase({
  item,
  compacta = false,
}: {
  item: { swapSku?: string; swapImage?: string; swapQtyPerUnit?: number; quantity: number; note?: string };
  /** Versão para a nota de separação impressa (sem fundo colorido). */
  compacta?: boolean;
}) {
  const [info, setInfo] = useState<PillowcaseInfo | null>(null);
  const sku = item.swapSku;
  useEffect(() => {
    if (!sku) return;
    const [productId, variantId] = [sku.slice(0, sku.indexOf('_')), sku.slice(sku.indexOf('_') + 1)];
    getDoc(doc(db, 'products', productId))
      .then(s => {
        const p = s.data() as
          | { name?: string; images?: string[]; variants?: Array<PillowcaseInfo['variant'] & { id: string }> }
          | undefined;
        if (!p) return;
        setInfo({ name: p.name ?? '', image: p.images?.[0], variant: p.variants?.find(v => v.id === variantId) });
      })
      .catch(() => {});
  }, [sku]);

  if (!sku) {
    return item.note ? <p className="mt-1 text-[15px] font-medium text-clay sm:text-[12px]">{item.note}</p> : null;
  }
  // Estoque da fronha é em pares; o jogo leva swapQtyPerUnit pares por unidade.
  const pillowcaseCount = Math.round((item.swapQtyPerUnit ?? 1) * 2 * item.quantity);
  const image = item.swapImage || info?.image;
  const detail = info?.variant ? variantLabel(info.variant) : '';

  return (
    <div
      className={`mt-2 flex items-center gap-3 rounded-lg ${compacta ? 'border border-neutral-400 px-2 py-1.5' : 'border border-clay/40 bg-clay/5 px-3 py-2'}`}
    >
      {image && (
        <img
          src={image}
          alt={`Fronha escolhida: ${info?.name ?? sku}`}
          width={44}
          height={44}
          className="border border-mist h-11 w-11 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="min-w-0">
        <p className={`text-[15px] font-bold sm:text-[13px] ${compacta ? 'text-neutral-600' : 'text-clay'}`}>
          Trocar a fronha do jogo por
        </p>
        <p className="text-[15px] leading-snug font-semibold text-ink sm:text-[13px]">
          {pillowcaseCount} {pillowcaseCount === 1 ? 'fronha' : 'fronhas'} ·{' '}
          {info?.name ?? item.note?.replace(/^Fronha trocada:\s*/i, '') ?? 'fronha escolhida'}
          {detail && <span className="font-normal text-mid"> · {detail}</span>}
        </p>
        <p className="font-mono text-[13px] text-faint sm:text-[12px]">SKU: {sku}</p>
      </div>
    </div>
  );
}
