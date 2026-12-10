'use client';
import { useState } from 'react';
import Link from 'next/link';
import { IconArrowLeft, IconListCheck, IconPrint, IconCamera } from '@/components/ui/Icon';
import { Bipar } from '@/components/painel/pecas/Bipar';
import { Etiquetar, type EtiquetarInicio } from '@/components/painel/pecas/Etiquetar';
import { Inventario } from '@/components/painel/pecas/Inventario';

type Aba = 'bipar' | 'etiquetar' | 'inventario';
const ABAS: Array<{ id: Aba; nome: string; icone: typeof IconCamera; ajuda: string }> = [
  { id: 'bipar', nome: 'Bipar saída', icone: IconCamera, ajuda: 'Bipe a etiqueta para dar baixa no balcão.' },
  { id: 'etiquetar', nome: 'Etiquetar', icone: IconPrint, ajuda: 'Gere e imprima a etiqueta de cada peça.' },
  { id: 'inventario', nome: 'Inventário', icone: IconListCheck, ajuda: 'Bipe a prateleira toda e veja o que falta.' },
];

export default function PecasPage() {
  const [aba, setAba] = useState<Aba>('bipar');
  const [inicio, setInicio] = useState<EtiquetarInicio | null>(null);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4">
        <Link href="/painel/estoque" className="-ml-1 inline-flex items-center gap-1 rounded-full px-1 text-[12.5px] font-semibold text-faint hover:text-ink">
          <IconArrowLeft size={14} />Estoque
        </Link>
        <h1 className="font-display mt-1 text-[26px] leading-tight font-normal text-ink">Etiquetas das peças</h1>
        <p className="mt-1 text-[13px] text-faint">{ABAS.find(a => a.id === aba)?.ajuda}</p>
      </div>
      <div role="tablist" className="mb-5 grid grid-cols-3 gap-1 rounded-full bg-warm p-1">
        {ABAS.map(a => {
          const Icone = a.icone;
          return (
            <button key={a.id} role="tab" aria-selected={aba === a.id} onClick={() => { setInicio(null); setAba(a.id); }}
              className={`flex h-11 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition-all ${aba === a.id ? 'bg-ink text-paper shadow-sm' : 'text-mid hover:text-ink'}`}>
              <Icone size={15} />
              {a.nome}
            </button>
          );
        })}
      </div>
      {aba === 'bipar' && <Bipar />}
      {aba === 'etiquetar' && <Etiquetar key={inicio?.sku ?? ''} inicio={inicio} />}
      {aba === 'inventario' && (
        <Inventario onEtiquetar={(sku, quantidade) => {
          setInicio({ sku, quantidade: Math.min(200, quantidade), existente: true });
          setAba('etiquetar');
        }} />
      )}
    </div>
  );
}
