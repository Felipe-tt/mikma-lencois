'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { pendingNavigation, startNavigation } from '@/components/ui/NavigationProgress';
import { Select } from '@/components/ui/Select';
import { catalogUrl } from '@/lib/catalog/catalogUrl';

interface Props {
  current?: string;
  /** Na busca a ordem padrão é a de quem mais bate com o que foi digitado. */
  search?: boolean;
}

export function SortSelect({ current, search = false }: Props) {
  const options = [
    // Na busca a lista vem do mais parecido para o menos; "Mais recentes"
    // ali descrevia uma ordem que não era a da tela.
    { value: '', label: search ? 'Mais relevantes' : 'Mais recentes' },
    { value: 'preco_asc', label: 'Menor preço' },
    { value: 'preco_desc', label: 'Maior preço' },
  ];

  const router = useRouter();
  const serverValue = current ?? '';
  // O botão mostra a ordem escolhida no toque. Antes ficava com a antiga
  // até a lista nova chegar e só então trocava, parecia que não tinha pegado.
  // A lista nova chegou (ou a pessoa voltou pelo navegador): vale a do servidor.
  const [picked, setPicked] = useState<string | null>(null);
  const [lastServer, setLastServer] = useState(serverValue);
  if (serverValue !== lastServer) {
    setLastServer(serverValue);
    setPicked(null);
  }
  const shown = picked ?? serverValue;

  // Navegação do Next em vez de recarregar a página inteira; volta pra
  // primeira página da lista quando muda a ordem.
  function handleChange(value: string) {
    // Mesma ordem de novo: nada muda, a lista não precisa apagar e voltar.
    if (value === shown) return;
    setPicked(value);
    // Filtro tocado que ainda carrega entra junto: o endereço é o de antes dele.
    const waiting = pendingNavigation();
    const { search: now } = waiting?.pathname === '/produtos' ? waiting : window.location;
    const href = catalogUrl(now, 'ordem', value);
    startNavigation(href);
    router.push(href, { scroll: false });
  }

  return (
    <Select
      value={shown}
      onChange={handleChange}
      options={options}
      fitContentEnd
      ariaLabel="Ordenar produtos"
      triggerClassName="h-11 text-[12.5px] text-ink border border-mist-d bg-paper pl-4 pr-3 cursor-pointer hover:bg-warm transition-colors rounded-full flex items-center justify-between gap-2 min-w-[150px]"
    />
  );
}
