import { pt, type Pt } from './caminho';
import { CLAY, desenharPonto, TINTA } from './fio';
import { opacidade } from './letras';
import { planejar } from './planejar';
import { POR_PONTO } from './pontos';

/** Proporção do logo (altura sobre largura). */
export const ALTURA_DO_LOGO = 0.3025;

/** O logo da Mikma, bordado por cima do impresso na chegada. */
export function criarLogo(canvas: HTMLCanvasElement, dpr: number) {
  const x = canvas.getContext('2d');
  let partes: Array<{ pontos: Float32Array; cor: typeof CLAY }> = [];
  let largura = 0;
  let linha = 1;
  let feitos = 0;
  let f = 0;
  let ultimo: Pt = pt(0, 0);
  let imagens: Promise<HTMLImageElement[]> | null = null;
  const total = () => partes.reduce((n, p) => n + p.pontos.length / POR_PONTO, 0);

  const carregar = () =>
    (imagens ??= Promise.all(
      ['marca', 'estrela'].map(async nome => {
        const i = new Image();
        i.src = `/brand/mikma-${nome}.svg`;
        await i.decode();
        return i;
      }),
    ));

  /** Pinta o que falta, sem passar do tempo do quadro. Devolve se ainda falta. */
  function andar(limite: number) {
    if (!x) return false;
    const ate = Math.round(f * total());
    let antes = 0;
    for (const { pontos, cor } of partes) {
      const n = pontos.length / POR_PONTO;
      for (; feitos < Math.min(ate, antes + n); feitos++) {
        const i = (feitos - antes) * POR_PONTO;
        desenharPonto(x, pontos, i, linha, cor);
        ultimo = pt(pontos[i + 2], pontos[i + 3]);
        if (!(feitos & 15) && performance.now() > limite) return true;
      }
      antes += n;
    }
    return false;
  }

  async function planejarEm(w: number) {
    const R = Math.min(1.7, 620 / w);
    const l = Math.max(1.15, w / 235);
    const tela = document.createElement('canvas');
    const [cw, ch] = [Math.ceil(w * R), Math.ceil(w * ALTURA_DO_LOGO * R)];
    tela.width = cw;
    tela.height = ch;
    const cx = tela.getContext('2d', { willReadFrequently: true });
    if (!cx) return [];
    const pedidos = (await carregar()).map((im, i) => {
      cx.clearRect(0, 0, cw, ch);
      // Engorda meio fio para cada lado: haste fina demais não segura ponto.
      const g = i ? 0.2 : 0.42;
      for (const [dx, dy] of [
        [0, 0],
        [g, 0],
        [-g, 0],
        [0, g],
        [0, -g],
      ]) {
        cx.drawImage(im, dx * R, dy * R, cw, ch);
      }
      // "Lençóis" é miúdo demais para o ponto cetim: fica tecido na etiqueta.
      if (!i) cx.clearRect(cw * 0.675, ch * 0.69, cw, ch);
      return planejar({
        alfa: opacidade(cx, cw, ch),
        w: cw,
        h: ch,
        escala: R,
        linha: l,
        raio: Math.max(2, Math.round((w / 100) * R)),
        semente: 77 + i,
      });
    });
    linha = l;
    return (await Promise.all(pedidos)).map((pontos, i) => ({
      pontos: pontos.map((v, k) => (k % POR_PONTO === 4 ? v : v / R)),
      cor: i ? CLAY : TINTA,
    }));
  }

  return {
    /** Planeja o logo na largura pedida e refaz o que já estava bordado. */
    async preparar(w: number) {
      if (Math.abs(w - largura) > 0.5) {
        largura = w;
        const novas = await planejarEm(w);
        if (largura !== w) return; // a tela mudou no meio: a chamada seguinte refaz
        partes = novas;
      } else if (canvas.width === Math.round(w * dpr)) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(w * ALTURA_DO_LOGO * dpr);
      x?.setTransform(dpr, 0, 0, dpr, 0, 0);
      feitos = 0;
    },
    andar,
    pronto: () => partes.length > 0,
    /** Quanto do logo deve estar bordado (0 a 1); a pintura vem no andar(). */
    bordar: (ate: number) => void (f = ate),
    /** Último ponto, em px do logo. */
    ponta: () => ultimo,
  };
}
