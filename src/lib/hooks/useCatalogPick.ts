'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { replacedNavigation, startNavigation, useNavigationPending } from '@/components/ui/NavigationProgress';
import { catalogUrl } from '@/lib/catalog/catalogUrl';

type LinkClick = React.MouseEvent<HTMLAnchorElement>;

const opensElsewhere = (e: LinkClick) =>
  e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

/**
 * Filtro tocado enquanto a lista do anterior ainda carrega. O link da tela é
 * o da página antiga, sem o primeiro toque: "Casal" e logo "Areia" abria só
 * Areia, com o Casal ainda marcado. Aqui o segundo soma ao que está a caminho.
 */
export function useFilterLink() {
  const router = useRouter();
  return (e: LinkClick, param: string, valueFrom: (search: string) => string | null | undefined) => {
    if (opensElsewhere(e)) return;
    const waiting = replacedNavigation();
    if (waiting?.pathname !== '/produtos') return;
    e.preventDefault();
    const href = catalogUrl(waiting.search, param, valueFrom(waiting.search));
    startNavigation(href);
    router.push(href, { scroll: false });
  };
}

/**
 * Opção tocada marca na hora. Quando a navegação termina (ou a pessoa volta
 * pelo navegador), vale a do servidor, tenha ela mudado ou não.
 */
export function usePick<T>(server: T, param: string) {
  const { to } = useNavigationPending();
  const follow = useFilterLink();
  const [picked, setPicked] = useState<{ value: T } | null>(null);
  const [seen, setSeen] = useState({ server: String(server), waiting: !!to });
  if (seen.server !== String(server) || seen.waiting !== !!to) {
    if (seen.server !== String(server) || !to) setPicked(null);
    setSeen({ server: String(server), waiting: !!to });
  }

  /** Marca e segue; `value` é o que vai no endereço. Falso: o clique abre em outra aba. */
  function pick(e: LinkClick, next: T, value: string | null | undefined): boolean {
    if (opensElsewhere(e)) return false;
    setPicked({ value: next });
    follow(e, param, () => value);
    return true;
  }
  return { active: picked ? picked.value : server, pick, setPicked };
}
