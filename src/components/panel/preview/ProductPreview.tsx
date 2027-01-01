'use client';

import { SizeMeasures } from '@/components/product/SizeMeasures';
import { PackageIcon, PixSealIcon, TruckIcon } from '@/components/product/TrustIcons';
import { measuresNote } from '@/lib/catalog/measures';
import type { StoreSettings } from '@/lib/settings/storeSettings';
import { packageContents, parseTable } from '@/lib/shipping/packageContents';

function EmptyTableHint({ label }: { label: string }) {
  return (
    <p className="border border-dashed border-[#E4DED5] py-6 text-center text-[12px] text-faint italic">{label}</p>
  );
}

/** Espelha o bloco "Garantias" (trust signals) da página do produto */
export function ProductTrustPreview({ s }: { s: StoreSettings }) {
  const items = [
    { text: s.productTrust1 || 'Entrega local em Blumenau: cerca de 1h depois de sair da loja', Icon: TruckIcon },
    { text: s.productTrust2 || 'Frete para todo o Brasil com rastreio', Icon: PackageIcon },
    { text: s.productTrust3 || 'Pagamento PIX com confirmação imediata', Icon: PixSealIcon },
  ];

  return (
    <div className="bg-white px-6 py-10 sm:px-10 sm:py-14 dark:bg-warm">
      <p className="mb-5 text-[13px] font-semibold text-faint">Como aparece na página do produto</p>
      <div className="border-mist flex max-w-[420px] flex-col gap-2.5 border-t pt-5">
        {items.map(({ text, Icon }, i) => (
          <div key={i} className="flex items-center gap-3 text-[13px] text-mid">
            <span className="shrink-0 text-clay/80">
              <Icon />
            </span>
            <span>{text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Espelha as medidas que aparecem embaixo do seletor de tamanho, na compra */
export function SizeGuidePreview({ s }: { s: StoreSettings }) {
  const { columns, rows } = parseTable(s.sizeGuideColumns, s.sizeGuideRows);
  const lines = packageContents(columns, rows);

  return (
    <div className="bg-white px-6 py-10 sm:px-10 sm:py-14 dark:bg-warm">
      <p className="mb-2 text-[13px] font-semibold text-faint">Como aparece embaixo do tamanho, na compra</p>
      <p className="mb-6 text-[12px] text-faint">O cliente vê só o tamanho que escolheu; aqui aparecem todos.</p>
      {lines.length > 0 ? (
        <div className="flex max-w-[420px] flex-col gap-6">
          {lines.map(line => (
            <div key={line.size}>
              <p className="text-[13px] font-semibold text-ink">{line.size}</p>
              <SizeMeasures line={line} />
            </div>
          ))}
          {s.sizeGuideNote && <p className="text-[11px] text-faint">{measuresNote(s.sizeGuideNote)}</p>}
        </div>
      ) : (
        <EmptyTableHint label="Preencha as medidas do lençol e da fronha para aparecer aqui." />
      )}
    </div>
  );
}
