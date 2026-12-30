'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const carregar = () => import('@/lib/auth/entrada.client');

/** Vai para o login com a transição; se ela não carregar, vai direto. */
export function irComLencol(navegar: () => void | false) {
  void carregar().then(m => m.entrarCom(navegar), navegar);
}

/**
 * Página que pede conta, aberta por quem não entrou. Se nesse meio tempo a
 * pessoa foi para outro lugar (excluiu a conta e voltou à capa), fica lá.
 */
export function pedirLogin(router: ReturnType<typeof useRouter>) {
  const daqui = location.pathname;
  irComLencol(() => {
    if (location.pathname !== daqui) return false;
    router.replace('/entrar');
  });
}

const DAS_CONTAS = /^\/(entrar|cadastro)\/?$/;
function destino(e: Event) {
  const a = e.target instanceof Element ? e.target.closest('a') : null;
  if (!a || a.origin !== location.origin || (a.target && a.target !== '_self')) return null;
  return DAS_CONTAS.test(a.pathname) ? a.pathname + a.search : null;
}

/**
 * Todo link da loja para entrar ou criar conta passa por aqui: o vento traz
 * o lençol e o login aparece nele. O código e o desenho só baixam depois que
 * a pessoa mexe na página; abrir em outra aba continua funcionando.
 */
export function EntradaNoLogin() {
  const router = useRouter();
  useEffect(() => {
    const fim = new AbortController();
    const op = { capture: true, passive: true, signal: fim.signal };
    const mexeu = () => {
      if (document.querySelector('a[href="/entrar"]')) {
        void carregar().then(
          m => m.preparar(),
          () => {},
        );
      }
    };
    for (const ev of ['pointerdown', 'pointermove', 'scroll', 'keydown']) {
      window.addEventListener(ev, mexeu, { ...op, once: true });
    }
    const vai = (e: Event) => {
      const href = destino(e);
      if (!href) return;
      router.prefetch(href);
      void carregar().then(
        m => m.adiantar(),
        () => {},
      );
    };
    for (const ev of ['pointerover', 'pointerdown', 'focusin']) window.addEventListener(ev, vai, op);
    window.addEventListener(
      'click',
      e => {
        const href = destino(e);
        if (!href || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        // O Link do Next respeita: quem navega é o fim da transição.
        e.preventDefault();
        irComLencol(() => router.push(href));
      },
      { capture: true, signal: fim.signal },
    );
    return () => fim.abort();
  }, [router]);
  return null;
}
