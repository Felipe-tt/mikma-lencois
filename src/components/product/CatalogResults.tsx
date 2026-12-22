'use client';

import { useLinkStatus } from 'next/link';
import { useNavigationPending } from '@/components/ui/NavigationProgress';

/**
 * Resultados do catálogo. Trocar aba, tamanho ou ordem é navegação para a
 * mesma página: o loading.tsx não aparece e a lista antiga ficava parada até
 * a nova chegar. Enquanto carrega, a lista atual fica esmaecida no lugar.
 * Antes ela virava 8 esqueletos: a página encolhia, a rolagem pulava (com 48
 * produtos, quem estava no meio da lista ia parar no rodapé) e crescia de
 * novo quando a lista chegava.
 */
export function CatalogResults({ children }: { children: React.ReactNode }) {
  const { visible, to } = useNavigationPending();
  // "Ver mais" só acrescenta: a lista fica como está e o botão mostra que carrega.
  const loading = visible && to?.pathname === '/produtos' && !onlyPageChanged(to);
  return (
    <div aria-busy={loading || undefined}
      className={`transition-opacity ${loading ? 'pointer-events-none opacity-45 duration-150 ease-out' : 'duration-200 ease-in'}`}>
      <span role="status" className="sr-only">{loading ? 'Carregando produtos' : ''}</span>
      {children}
    </div>
  );
}

function onlyPageChanged(to: URL) {
  const here = new URLSearchParams(window.location.search);
  const next = new URLSearchParams(to.search);
  here.delete('pagina'); next.delete('pagina');
  here.sort(); next.sort();
  return here.toString() === next.toString();
}

/** Texto do "Ver mais produtos": vira "Carregando…" com o toque, sem o botão mudar de largura. */
export function LoadMoreLabel() {
  const { pending } = useLinkStatus();
  return (
    <span className="grid">
      <span className={`col-start-1 row-start-1 ${pending ? 'invisible' : ''}`}>Ver mais produtos</span>
      <span aria-hidden={!pending} className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${pending ? '' : 'invisible'}`}>
        <span className="spinner-dark" aria-hidden="true" />Carregando…
      </span>
    </span>
  );
}
