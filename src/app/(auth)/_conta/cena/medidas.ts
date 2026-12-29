import type { Retangulo } from './luz';

/** O que a cena precisa saber da página: quem manda no lugar das coisas é o CSS (auth.css). */
export interface Medidas {
  /**
   * Quantos px da página vale uma unidade da cena. Acima de LARGURA a cena é a
   * mesma, só ampliada: as dobras não ficam finas demais para a grade delas.
   */
  z: number;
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

const LARGURA = 1920;

function achar(pagina: Element, seletor: string) {
  const el = pagina.querySelector<HTMLElement>(seletor);
  if (!el) throw new Error(`cena: falta ${seletor}`);
  return el;
}

export function medirPagina(pagina: HTMLElement): Medidas {
  const p = pagina.getBoundingClientRect();
  const largo = getComputedStyle(pagina).getPropertyValue('--aut-largo').trim() === '1';
  const z = largo ? Math.max(1, pagina.clientWidth / LARGURA) : 1;
  const lugar = (el: Element): Retangulo => {
    const r = el.getBoundingClientRect();
    return { x: (r.left - p.left) / z, y: (r.top - p.top) / z, w: r.width / z, h: r.height / z };
  };
  return {
    z,
    W: pagina.clientWidth / z,
    H: pagina.offsetHeight / z,
    V: Math.max(560, document.documentElement.clientHeight) / z,
    largo,
    etiqueta: lugar(achar(pagina, '.aut-etiqueta')),
    forma: lugar(achar(pagina, '.aut-passo')),
    links: Array.from(pagina.querySelectorAll('.aut-canto'), lugar),
  };
}
