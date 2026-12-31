import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

import { confirmDialog } from '@/components/ui/ConfirmDialog';

// Marca a entrada extra do histórico que segura o "voltar" do celular.
const KEY = 'saidaGuardada';

// "Voltar" feito por aqui para tirar a entrada extra: o popstate dele não é
// do usuário e não vai para o Next (a página é a mesma). Se a tela voltar a
// ter mudança antes dele chegar, a entrada é recolocada só depois.
let silentBack = false;
let afterSilentBack: (() => void) | null = null;
function onSilentPop(e: PopStateEvent) {
  e.stopImmediatePropagation();
  window.removeEventListener('popstate', onSilentPop, true);
  silentBack = false;
  const next = afterSilentBack;
  afterSilentBack = null;
  next?.();
}
function dropEntry() {
  silentBack = true;
  window.addEventListener('popstate', onSilentPop, true);
  window.history.back();
}

// Só uma tela por vez segura o voltar (duas entradas extras se confundiriam).
let owner: string | null = null;

/**
 * Pergunta antes de sair de uma tela com alterações não salvas.
 *
 * Só beforeunload não bastava: ele não dispara na navegação interna do
 * Next (barra de baixo, menu, links), e a contagem de estoque ou as
 * configurações sumiam ao tocar em "Pedidos". Aqui um listener de clique
 * em fase de captura no document segura qualquer <a href> interno antes do
 * <Link> do Next, pergunta e, confirmando, navega.
 *
 * O botão voltar do celular também saía calado. Com mudança na tela entra
 * uma entrada extra no histórico (mesma URL): o voltar tira só ela, a tela
 * continua e a pergunta aparece. "Continuar editando" recoloca a entrada
 * (no toque, para o Chrome não pular a entrada no próximo voltar); "Sair"
 * volta de verdade. Salvou ou descartou: a entrada sai em silêncio. O
 * listener é de captura e para o evento antes do Next, que senão tentaria
 * restaurar a página. O passo a passo do produto novo (wizardHistory) usa
 * outras entradas e só existe no cadastro, onde esta guarda fica desligada.
 *
 * `leave(href)` sai sem perguntar de novo (depois de um Cancelar que já
 * perguntou), trocando a entrada extra em vez de deixá-la no histórico.
 */
export function useUnsavedGuard(
  dirty: boolean,
  {
    message = 'Sair sem salvar?',
    detail = 'As alterações que você fez nesta tela vão se perder.',
    backHref = '/painel',
  }: { message?: string; detail?: string; backHref?: string } = {},
) {
  const router = useRouter();
  const leaving = useRef(false);

  const leave = useCallback(
    (href: string) => {
      leaving.current = true;
      if ((window.history.state as Record<string, unknown> | null)?.[KEY]) router.replace(href);
      else router.push(href);
    },
    [router],
  );

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    const id = Math.random().toString(36).slice(2);
    const holdsBack = owner === null;
    if (holdsBack) owner = id;
    // A pergunta está aberta; voltas a mais enquanto isso são desfeitas.
    let asking = false;
    let selfForward = false;

    const state = () => window.history.state as Record<string, unknown> | null;
    function arm() {
      if (state()?.[KEY]) window.history.replaceState({ ...state(), [KEY]: id }, '');
      else window.history.pushState({ [KEY]: id }, '');
    }

    function ask() {
      return confirmDialog({
        message,
        detail,
        confirmLabel: 'Sair sem salvar',
        cancelLabel: 'Continuar editando',
        variant: 'danger',
      });
    }

    function onPopState(e: PopStateEvent) {
      if (leaving.current) return;
      e.stopImmediatePropagation();
      if (selfForward) {
        selfForward = false;
        return;
      }
      if (asking) {
        // Voltou de novo com a pergunta na tela: fica nesta página.
        selfForward = true;
        window.history.go(1);
        return;
      }
      // Avançou de volta para a entrada extra: nada a perguntar.
      if (state()?.[KEY]) return;
      asking = true;
      ask().then(({ confirmed }) => {
        asking = false;
        if (!confirmed) {
          arm();
          return;
        }
        leaving.current = true;
        const nav = (window as { navigation?: { canGoBack?: boolean } }).navigation;
        // Aberta direto pelo endereço: não há tela anterior para voltar.
        if (nav?.canGoBack === false) router.replace(backHref);
        else window.history.back();
      });
    }

    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = '';
    }

    function onClick(e: MouseEvent) {
      if (leaving.current || e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // nova aba/janela
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Âncora na mesma página não sai da tela.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      e.preventDefault();
      e.stopPropagation();
      const href = url.pathname + url.search + url.hash;
      ask().then(({ confirmed }) => {
        if (confirmed) leave(href);
      });
    }

    if (holdsBack) {
      if (silentBack) afterSilentBack = arm;
      else arm();
      window.addEventListener('popstate', onPopState, true);
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      if (!holdsBack) return;
      owner = null;
      window.removeEventListener('popstate', onPopState, true);
      if (afterSilentBack === arm) afterSilentBack = null;
      // Salvou ou descartou ainda nesta tela: tira a entrada extra.
      else if (!leaving.current && state()?.[KEY] === id) dropEntry();
    };
  }, [dirty, message, detail, backHref, router, leave]);

  return { leave };
}

const OVERLAY_KEY = 'janelaAberta';

/**
 * Janela de tela cheia: o voltar do celular fecha só ela, em vez de sair da
 * página. Com a guarda acima já segurando o voltar, não faz nada: ela pergunta.
 */
export function useBackCloses(onBack: () => void) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (owner !== null) return;
    const id = Math.random().toString(36).slice(2);
    const holding = () => (window.history.state as Record<string, unknown> | null)?.[OVERLAY_KEY] === id;
    const arm = () => window.history.pushState({ ...window.history.state, [OVERLAY_KEY]: id }, '');
    function onPop(e: PopStateEvent) {
      if (holding()) return;
      e.stopImmediatePropagation();
      latest.current();
    }
    if (silentBack) afterSilentBack = arm;
    else arm();
    window.addEventListener('popstate', onPop, true);
    return () => {
      window.removeEventListener('popstate', onPop, true);
      if (afterSilentBack === arm) afterSilentBack = null;
      else if (holding()) dropEntry();
    };
  }, []);
}
