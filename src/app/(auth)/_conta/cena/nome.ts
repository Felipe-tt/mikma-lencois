import { letras } from '../primeiroNome';
import { entre, pt, type Pt } from './caminho';
import { CLAY, desenharPonto } from './fio';
import { letraBordada, linhaDe, type Bordado, type Fonte } from './letras';
import { POR_PONTO } from './pontos';

/**
 * O nome bordado na etiqueta, letra por letra, enquanto a pessoa digita.
 * Apagar desmancha os pontos. Quando o nome cresce, as letras diminuem e,
 * com a pessoa parada, cada uma é refeita com a linha na grossura certa.
 */
export interface Area {
  /** Meio, topo, altura e largura do vão da etiqueta onde o nome cabe. */
  x: number;
  topo: number;
  alt: number;
  w: number;
  max: number;
}

interface Tela {
  g: Bordado;
  c: HTMLCanvasElement;
  cx: CanvasRenderingContext2D;
  tam: number;
  feitos: number;
}

interface Celula {
  ch: string;
  /** Quanto da letra já está bordado (0 a 1). */
  f: number;
  /** Posição e destino, em unidades do tamanho da letra. */
  x: number;
  xa: number;
  sai: boolean;
  tela: Tela | null;
  /** Refeita no tamanho novo, ainda sendo pintada. */
  nova: Tela | null;
  /** Tamanho já pedido ao planejamento. */
  pedido: number;
}

/** Tempo de pintura por quadro: o resto fica para o próximo. */
const PINTURA_MS = 5;
const RAZAO = 1.09;
const numero = (t: Tela) => t.g.pontos.length / POR_PONTO;

export function criarNome(x: CanvasRenderingContext2D, dpr: number, fonte: Fonte, acorda: () => void) {
  let celulas: Celula[] = [];
  let area: Area = { x: 0, topo: 0, alt: 1, w: 1, max: 1 };
  let atual = '';
  let tam = 0;
  let tamAlvo = 0;
  let y = 0;
  let yAlvo = 0;
  let digitou = 0;
  let pressa = 1;
  let bordando: Celula | null = null;

  const largura = (s: string, t: number) => {
    x.font = fonte(100);
    return (x.measureText(s).width * t) / 100;
  };

  /** Tamanho e altura do nome: preenche o vão sem encostar no logo. */
  function ajustar() {
    if (!atual) {
      yAlvo = area.topo + area.alt * 0.74;
      y ||= yAlvo;
      tamAlvo ||= area.max;
      return;
    }
    x.font = fonte(100);
    const m = x.measureText(atual);
    const sobe = Math.max(72, m.actualBoundingBoxAscent) / 100;
    const desce = Math.max(2, m.actualBoundingBoxDescent) / 100;
    const t = Math.max(18, Math.min(area.max, (area.w / m.width) * 100, area.alt / (sobe + desce)));
    // Poucos tamanhos possíveis: a letra já feita serve de novo.
    tamAlvo = Math.round(18 * RAZAO ** Math.floor(Math.log(t / 18 + 1e-6) / Math.log(RAZAO)));
    yAlvo = area.topo + (area.alt - (sobe + desce) * tamAlvo) / 2 + sobe * tamAlvo;
    y ||= yAlvo;
  }

  function tela(g: Bordado, tamanho: number): Tela | null {
    const c = document.createElement('canvas');
    c.width = Math.ceil((g.caixa.w + 6) * dpr);
    c.height = Math.ceil((g.caixa.h + 6) * dpr);
    const cx = c.getContext('2d');
    if (!cx) return null;
    cx.setTransform(dpr, 0, 0, dpr, (3 - g.caixa.x) * dpr, (3 - g.caixa.y) * dpr);
    return { g, c, cx, tam: tamanho, feitos: 0 };
  }

  /** Pede a letra ao planejamento; quando chega, a pintura segue no próximo quadro. */
  function pedir(cel: Celula) {
    if (cel.pedido === tamAlvo) return;
    const tamanho = tamAlvo;
    cel.pedido = tamanho;
    void letraBordada(cel.ch, tamanho, fonte).then(g => {
      if (cel.pedido !== tamanho) return;
      const t = tela(g, tamanho);
      if (cel.tela) cel.nova = t;
      else cel.tela = t;
      acorda();
    });
  }

  /** Pinta até o ponto `n`, sem passar do tempo do quadro. */
  function pintar(t: Tela, n: number, limite: number) {
    const ate = Math.max(0, Math.min(numero(t), Math.round(n)));
    if (ate < t.feitos) {
      t.cx.save();
      t.cx.setTransform(1, 0, 0, 1, 0, 0);
      t.cx.clearRect(0, 0, t.c.width, t.c.height);
      t.cx.restore();
      t.feitos = 0;
    }
    const linha = linhaDe(t.tam);
    while (t.feitos < ate) {
      desenharPonto(t.cx, t.g.pontos, t.feitos * POR_PONTO, linha, CLAY);
      t.feitos++;
      if (!(t.feitos & 7) && performance.now() > limite) return false;
    }
    return true;
  }

  function escrever(nome: string, imediato: boolean) {
    if (nome === atual && !imediato) return;
    const novo = letras(nome);
    const velho = celulas.filter(c => !c.sai);
    const curto = Math.min(novo.length, velho.length);
    let i = 0;
    let j = 0;
    while (i < curto && novo[i] === velho[i].ch) i++;
    while (j < curto - i && novo[novo.length - 1 - j] === velho[velho.length - 1 - j].ch) j++;
    atual = nome;
    ajustar();
    if (!velho.length || !tam) tam = tamAlvo;
    const meio = novo
      .slice(i, novo.length - j)
      .map((ch): Celula => ({ ch, f: 0, x: NaN, xa: 0, sai: false, tela: null, nova: null, pedido: 0 }));
    for (const c of velho.slice(i, velho.length - j)) c.sai = true;
    const vivas = [...velho.slice(0, i), ...meio, ...velho.slice(velho.length - j)];
    const L = largura(nome, 1);
    let antes = '';
    for (const c of vivas) {
      antes += c.ch;
      c.xa = largura(antes, 1) - largura(c.ch, 1) - L / 2;
      if (Number.isNaN(c.x)) c.x = c.xa;
    }
    celulas = imediato ? vivas : [...vivas, ...celulas.filter(c => c.sai)];
    digitou = imediato ? 0 : performance.now();
    if (imediato) {
      y = yAlvo;
      tam = tamAlvo;
      for (const c of vivas) {
        c.f = 1;
        c.x = c.xa;
      }
    }
    acorda();
  }

  /** Um quadro. Devolve se ainda há o que fazer. */
  function andar(dt: number) {
    const limite = performance.now() + PINTURA_MS;
    const segue = (v: number, alvo: number, k: number, perto: number) =>
      Math.abs(v - alvo) > perto ? entre(v, alvo, 1 - Math.exp(-dt * k)) : alvo;
    const pendentes = celulas.filter(c => c.sai || c.f < 1).length;
    const ritmo = (dt / 0.34) * Math.max(1, pendentes * 0.75) * pressa;
    tam = segue(tam, tamAlvo, 13, 0.05);
    y = segue(y, yAlvo, 13, 0.1);
    let vivo = tam !== tamAlvo || y !== yAlvo;
    let entrando = Math.min(3, Math.ceil(pendentes / 2.5));
    bordando = null;
    const parada = performance.now() - digitou > 350;
    for (const c of celulas) {
      if (!c.tela) {
        pedir(c); // sem ela não há o que mexer: a chegada acorda a cena
        if (c.sai) c.f = 0;
        else entrando--;
        continue;
      }
      if (c.sai) {
        c.f -= (dt / 0.19) * Math.max(1, pendentes * 0.6);
        bordando = c;
        vivo = true;
      } else {
        c.x = segue(c.x, c.xa, 14, 0.0005);
        vivo ||= c.x !== c.xa;
        if (c.f < 1) {
          vivo = true;
          if (entrando-- > 0) {
            c.f = Math.min(1, c.f + ritmo);
            bordando = c;
          }
        }
      }
      if (!pintar(c.tela, c.f * numero(c.tela), limite)) vivo = true;
      if (c.sai || c.tela.tam === tamAlvo) continue;
      if (tam !== tamAlvo || !parada) vivo = true;
      else if (!c.nova || c.nova.tam !== tamAlvo) pedir(c);
      else if (pintar(c.nova, c.f * numero(c.nova), limite)) {
        c.tela = c.nova;
        c.nova = null;
        vivo = true;
      } else vivo = true;
    }
    celulas = celulas.filter(c => !(c.sai && c.f <= 0));
    return vivo;
  }

  /** Onde a agulha está: no último ponto bordado, em px da etiqueta. */
  function ponta(): Pt {
    const c = bordando ?? celulas.filter(k => !k.sai && k.f > 0).pop();
    if (!c?.tela?.g.pontos.length) return inicio();
    const n = Math.max(0, Math.min(numero(c.tela), Math.round(c.f * numero(c.tela))) - 1);
    const k = tam / c.tela.tam;
    const { pontos } = c.tela.g;
    return pt(area.x + c.x * tam + pontos[n * POR_PONTO + 2] * k, y + pontos[n * POR_PONTO + 3] * k);
  }
  const inicio = () =>
    pt(area.x - Math.min(area.w / 2, atual ? largura(atual, tamAlvo || area.max) / 2 : area.w * 0.28), y);

  function desenhar(w: number, h: number, risco: boolean, mexendo: boolean) {
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, w, h);
    if (risco && !celulas.length) {
      // Risco de lápis de tecido: onde o nome vai.
      const meio = area.w * 0.28;
      x.strokeStyle = 'rgba(96,74,56,.62)';
      x.lineWidth = 1.1;
      x.setLineDash([7, 5]);
      x.beginPath();
      x.moveTo(area.x - meio, y);
      x.lineTo(area.x + meio, y);
      x.stroke();
      x.setLineDash([]);
    }
    // Cada ponto já tem a sombra dele; a da letra inteira, desfocada, pesa e só entra quando ela para.
    if (!mexendo) {
      x.shadowColor = 'rgba(50,28,12,.34)';
      x.shadowBlur = 3 * dpr;
      x.shadowOffsetX = 0.8 * dpr;
      x.shadowOffsetY = 1.7 * dpr;
    }
    for (const c of celulas) {
      if (!c.tela) continue;
      const k = tam / c.tela.tam;
      const { caixa } = c.tela.g;
      const [cw, ch] = [c.tela.c.width / dpr, c.tela.c.height / dpr];
      x.drawImage(c.tela.c, area.x + c.x * tam + (caixa.x - 3) * k, y + (caixa.y - 3) * k, cw * k, ch * k);
    }
    x.shadowColor = 'transparent';
  }

  return {
    escrever,
    andar,
    desenhar,
    ponta,
    inicio,
    vazio: () => !celulas.length,
    bordando: () => bordando !== null,
    /** Quem volta não espera: o nome fica pronto antes de a loja abrir. */
    apressar: () => void (pressa = 2.8),
    /** A etiqueta mudou de tamanho: o nome se ajeita no vão novo (de uma vez, se a tela girou). */
    caber(nova: Area, deUmaVez: boolean) {
      area = nova;
      ajustar();
      if (!deUmaVez) return;
      y = 0;
      ajustar();
      if (atual) escrever(atual, true);
      else tam = tamAlvo = area.max;
    },
  };
}
