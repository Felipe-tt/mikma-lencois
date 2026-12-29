import { useEffect, useLayoutEffect, type RefObject } from 'react';

/** Abaixo disso (px visíveis) a etiqueta e o título encolhem. */
const POUCA_ALTURA = 480;

/**
 * O teclado do celular come metade da tela e o CSS não fica sabendo: aqui a
 * página é marcada (data-teclado) e, se preciso, rolada para o rótulo, o
 * campo e o botão do passo ficarem à vista juntos.
 */
export function useTeclado(pagina: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    const el = pagina.current;
    if (!vv || !el) return;
    const conferir = () => {
      const campo = document.activeElement;
      const digitando = campo?.matches('.aut-campo') && el.contains(campo);
      // Com zoom de pinça a altura visível também diminui: aí não é teclado.
      const aberto = Boolean(digitando) && vv.scale < 1.05 && vv.height < POUCA_ALTURA && window.innerWidth < 600;
      if (aberto === 'teclado' in el.dataset) return;
      if (!aberto) {
        delete el.dataset.teclado;
        return;
      }
      el.dataset.teclado = '';
      const forma = campo?.closest('form');
      const botao = forma?.querySelector('[type=submit]')?.getBoundingClientRect();
      const topo = campo?.getBoundingClientRect().top ?? 0;
      if (!botao) return;
      const falta = botao.bottom + 8 - vv.height;
      const cabe = topo - 32; // o rótulo continua aparecendo
      window.scrollBy({ top: Math.min(Math.max(falta, 0), cabe) + (topo < 32 ? topo - 32 : 0) });
    };
    vv.addEventListener('resize', conferir);
    return () => vv.removeEventListener('resize', conferir);
  }, [pagina]);
}

/**
 * O passo fica apoiado no pé da tela: um recado de erro o empurraria para
 * cima, com o campo fugindo do dedo. No primeiro envio ou saída de campo o
 * topo dele é preso onde está, e o recado cresce para baixo.
 */
export function useSemPulo(pagina: RefObject<HTMLElement | null>, passo: string) {
  // Layout: solta antes de o passo seguinte ser medido.
  useLayoutEffect(() => {
    const forma = pagina.current?.querySelector<HTMLElement>('.aut-forma');
    if (!forma) return;
    // A sobra da tela fica acima da marca e acima do formulário: prende as duas.
    const etiqueta = pagina.current?.querySelector<HTMLElement>('.aut-etiqueta');
    const pecas = etiqueta ? [etiqueta, forma] : [forma];
    const prender = () => {
      if (forma.style.marginTop) return;
      const margens = pecas.map(e => getComputedStyle(e).marginTop);
      pecas.forEach((e, i) => (e.style.marginTop = margens[i]));
    };
    const soltar = () => {
      for (const e of pecas) e.style.marginTop = '';
    };
    const parar = new AbortController();
    const { signal } = parar;
    forma.addEventListener('submit', prender, { signal, capture: true });
    forma.addEventListener('focusout', prender, { signal });
    window.addEventListener('resize', soltar, { signal });
    window.visualViewport?.addEventListener('resize', soltar, { signal });
    return () => {
      parar.abort();
      soltar();
    };
  }, [pagina, passo]);
}
