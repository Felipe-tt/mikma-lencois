import { useEffect, type RefObject } from 'react';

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
