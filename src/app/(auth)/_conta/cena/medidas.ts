import { pt, type Medidas } from './caminho';
import { ALTURA_DO_LOGO } from './logo';
import type { Area } from './nome';

/** O que a cena precisa saber da página: quem manda no lugar das coisas é o CSS (auth.css). */
export interface MedidasDaCena extends Medidas {
  /** Altura da janela do navegador. */
  V: number;
  forma: { x: number; y: number; w: number; h: number };
  /** O logo no lugar e no tamanho deste passo. */
  logo: { x: number; y: number; w: number; k: number };
  /** O vão da etiqueta onde o nome cabe. */
  nome: Area;
}

export function achar(pagina: Element, seletor: string) {
  const el = pagina.querySelector<HTMLElement>(seletor);
  if (!el) throw new Error(`cena: falta ${seletor}`);
  return el;
}

const variavel = (el: Element, nome: string) => parseFloat(getComputedStyle(el).getPropertyValue(nome)) || 0;

export function medirPagina(pagina: HTMLElement): MedidasDaCena {
  const etiqueta = achar(pagina, '.aut-etiqueta');
  const logo = achar(pagina, '.aut-logo-guia');
  const dados = achar(pagina, '.aut-dados');
  const vies = achar(pagina, '.aut-vies').offsetHeight;
  const r = pagina.getBoundingClientRect();
  const f = achar(pagina, '.aut-forma').getBoundingClientRect();
  const largo = variavel(pagina, '--aut-largo') === 1;
  const { offsetWidth: w, offsetHeight: h, offsetLeft: l, offsetTop: t } = etiqueta;
  const ang = (parseFloat(getComputedStyle(etiqueta).rotate) || 0) * (Math.PI / 180);
  const pino = largo ? 26 : 16; // a etiqueta gira em volta da costura de cima
  const cos = Math.cos(ang);
  const sen = Math.sin(ang);
  // O tamanho e o lugar do logo neste passo (encolhe e sobe quando há nome).
  const onde = getComputedStyle(logo).transform;
  const m = onde === 'none' ? null : new DOMMatrix(onde);
  const k = m?.a ?? 1;
  const lw = logo.offsetWidth;
  const ly = logo.offsetTop + (m?.f ?? 0);
  // O nome vai do pé do logo (já encolhido) até o texto de baixo.
  const folga = Math.min(14, h * 0.04);
  const topo = k ? ly + lw * ALTURA_DO_LOGO * k + folga : vies + folga;
  const pe = variavel(dados, '--some') ? h - vies - folga : dados.offsetTop - folga;
  return {
    W: r.width,
    H: r.height,
    V: Math.max(560, document.documentElement.clientHeight),
    largo,
    barra: achar(pagina, '.aut-barra').offsetHeight,
    etiqueta: { x: l, y: t, w, h, vies },
    naEtiqueta: (u, v) =>
      pt(l + w / 2 + (u - w / 2) * cos - (v - pino) * sen, t + pino + (u - w / 2) * sen + (v - pino) * cos),
    forma: { x: f.left - r.left, y: f.top - r.top, w: f.width, h: Math.min(f.height, 640) },
    logo: { x: logo.offsetLeft + (lw * (1 - k)) / 2, y: ly, w: lw, k },
    nome: { x: w / 2, topo, alt: pe - topo, w: w - (largo ? w * 0.16 : 44), max: largo ? h * 0.44 : 170 },
  };
}
