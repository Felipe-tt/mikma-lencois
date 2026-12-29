import type { Retangulo } from './luz';

/** O que a cena precisa saber da página: quem manda no lugar das coisas é o CSS (auth.css). */
export interface Medidas {
  /** Tamanho da página e altura da janela do navegador. */
  W: number;
  H: number;
  V: number;
  largo: boolean;
  etiqueta: Retangulo;
  /** Onde fica o texto: ali o pano é mais liso. */
  forma: Retangulo;
  links: Retangulo[];
}

function achar(pagina: Element, seletor: string) {
  const el = pagina.querySelector<HTMLElement>(seletor);
  if (!el) throw new Error(`cena: falta ${seletor}`);
  return el;
}

export function medirPagina(pagina: HTMLElement): Medidas {
  const p = pagina.getBoundingClientRect();
  const lugar = (el: Element): Retangulo => {
    const r = el.getBoundingClientRect();
    return { x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height };
  };
  return {
    W: pagina.clientWidth,
    H: pagina.offsetHeight,
    V: Math.max(560, document.documentElement.clientHeight),
    largo: getComputedStyle(pagina).getPropertyValue('--aut-largo').trim() === '1',
    etiqueta: lugar(achar(pagina, '.aut-etiqueta')),
    forma: lugar(achar(pagina, '.aut-passo')),
    links: Array.from(pagina.querySelectorAll('.aut-barra .aut-link'), lugar),
  };
}
