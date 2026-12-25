'use client';
import Link from 'next/link';
import { useState } from 'react';

import { Bipar } from '@/components/painel/pecas/Bipar';
import { Etiquetar, type EtiquetarInicio } from '@/components/painel/pecas/Etiquetar';
import { Inventario } from '@/components/painel/pecas/Inventario';
import { IconArrowLeft, IconListCheck, IconPrint, IconCamera } from '@/components/ui/Icon';
import { SegmentPill } from '@/components/ui/SegmentPill';
import { useClientValue } from '@/lib/hooks/useClientOnly';

type Tab = 'bipar' | 'etiquetar' | 'inventario';
const TABS: Array<{ id: Tab; nome: string; icone: typeof IconCamera; ajuda: string }> = [
  { id: 'bipar', nome: 'Saída', icone: IconCamera, ajuda: 'Bipe a peça que está saindo da loja.' },
  { id: 'etiquetar', nome: 'Etiquetar', icone: IconPrint, ajuda: 'Faça a etiqueta de cada peça.' },
  { id: 'inventario', nome: 'Conferir', icone: IconListCheck, ajuda: 'Bipe tudo da prateleira e veja o que falta.' },
];

// Vem do botão "Gerar etiqueta" do estoque (?etiquetar=<variação>).
function readLabelTab() {
  return new URLSearchParams(window.location.search).get('etiquetar');
}

export default function PiecesPage() {
  const urlSku = useClientValue(readLabelTab, null);
  const [chosenTab, setTab] = useState<Tab | null>(null);
  const [chosenStart, setStart] = useState<EtiquetarInicio | null | undefined>(undefined);
  const tab = chosenTab ?? (urlSku ? 'etiquetar' : 'bipar');
  const initialTab =
    chosenStart !== undefined ? chosenStart : urlSku ? { sku: urlSku, quantidade: 1, existente: true } : null;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4">
        <Link
          href="/painel/estoque"
          className="-ml-1 inline-flex h-10 items-center gap-1.5 rounded-full px-1 text-[15px] font-semibold text-faint hover:text-ink"
        >
          <IconArrowLeft size={18} />
          Estoque
        </Link>
        <h1 className="font-display mt-1 text-[28px] leading-tight font-normal text-ink">Etiquetas</h1>
        <p className="mt-1 text-[15.5px] text-mid">{TABS.find(a => a.id === tab)?.ajuda}</p>
      </div>
      <div role="tablist" className="relative mb-5 grid grid-cols-3 gap-1.5 rounded-3xl bg-warm p-1.5">
        <SegmentPill
          index={TABS.findIndex(a => a.id === tab)}
          count={TABS.length}
          inset={6}
          gap={6}
          className="rounded-[1.1rem] bg-ink shadow-sm"
        />
        {TABS.map(a => {
          const TabIcon = a.icone;
          return (
            <button
              key={a.id}
              role="tab"
              aria-selected={tab === a.id}
              onClick={() => {
                setStart(null);
                setTab(a.id);
              }}
              className={`relative flex h-[4.5rem] flex-col items-center justify-center gap-1 rounded-[1.1rem] text-[15px] font-semibold transition-colors ${tab === a.id ? 'text-paper' : 'text-mid hover:text-ink'}`}
            >
              <TabIcon size={22} />
              {a.nome}
            </button>
          );
        })}
      </div>
      {tab === 'bipar' && <Bipar />}
      {tab === 'etiquetar' && <Etiquetar key={initialTab?.sku ?? ''} inicio={initialTab} />}
      {tab === 'inventario' && (
        <Inventario
          onEtiquetar={(sku, quantity) => {
            setStart({ sku, quantidade: Math.min(200, quantity), existente: true });
            setTab('etiquetar');
          }}
        />
      )}
    </div>
  );
}
