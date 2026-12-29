/** O lençol que passa por cima da página ao entrar nas telas de conta e ao sair delas. */
const PUXA = 700;
/** Quanto leva para chegar: a pessoa está esperando o login. */
const TRAZ = 860;
/** Faixas em que o lençol anda. */
const FAIXAS = 40;
/** Diferença de tempo entre a primeira parte do pano a sair e a última. */
const ONDULA = 330;
const QUADROS = 30;
/** Quanto a franja de fios passa da tela, em fração da largura. */
const FRANJA = 0.34;

export const espera = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** A tela de conta à vista. A rota de onde se saiu pode continuar guardada no documento, escondida. */
export const naTela = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.aut-pagina')).find(p => p.getClientRects().length > 0);

/** Quanto a altura k do pano (0 no topo, 1 no pé) já andou em t ms, de 0 a 1. */
function andou(t: number, k: number) {
  const atraso = ONDULA * (0.5 * k + 0.25 * (1 + Math.sin(k * 8.5 + 0.7)));
  const p = Math.min(1, Math.max(0, (t - atraso) / PUXA));
  return p * p * (3 - 2 * p);
}

/** O pano com a borda de trás desfiada, um fio para cada lado que o vento soltou. */
function comFranja(pano: HTMLCanvasElement, ida: boolean) {
  const [w, h] = [pano.width, pano.height];
  const f = Math.round(w * FRANJA);
  const c = document.createElement('canvas');
  c.width = w + f;
  c.height = h;
  const x = c.getContext('2d')!;
  x.drawImage(pano, ida ? f : 0, 0);
  // A sobra é a beirada do pano esticada: cada linha vira a cor de um fio.
  x.drawImage(pano, ida ? 0 : w - 3, 0, 3, h, ida ? 0 : w, 0, f, h);
  x.globalCompositeOperation = 'destination-out';
  const fio = Math.max(1, Math.round(h / 620));
  for (let y = 0; y < h; y += fio) {
    const mecha = 0.55 + 0.2 * Math.sin((y / h) * 23) + 0.13 * Math.sin((y / h) * 71 + 1);
    const falta = f * Math.min(0.99, Math.max(0.05, mecha + (Math.random() - 0.5) * 0.75));
    // Poucos fios vão até a ponta, e ela some aos poucos.
    const ponta = falta + f * 0.16;
    const [de, ate] = ida ? [0, ponta] : [w + f, w + f - ponta];
    const g = x.createLinearGradient(de, 0, ate, 0);
    g.addColorStop(falta / ponta, '#000');
    g.addColorStop(1, 'transparent');
    x.fillStyle = g;
    x.fillRect(Math.min(de, ate), y, ponta, fio);
  }
  return c;
}

/**
 * Põe o lençol por cima de tudo, em faixas. Cada uma anda num tempo, e o
 * pano ondula enquanto passa. Só mexe em transform, então segue liso mesmo
 * com a página nova ainda montando. `ida`: sai pela direita; senão, pela esquerda.
 */
export function cobrir(pano: HTMLCanvasElement, ida: boolean) {
  const inteiro = comFranja(pano, ida);
  const capa = document.createElement('div');
  capa.setAttribute('aria-hidden', 'true');
  capa.dataset.lencol = '';
  Object.assign(capa.style, { position: 'fixed', inset: '0', zIndex: '2147483000', pointerEvents: 'none' });
  capa.style.overflow = 'clip';
  const alto = inteiro.height / FAIXAS;
  const faixas = Array.from({ length: FAIXAS }, (_, i) => {
    const c = document.createElement('canvas');
    const y = Math.floor(i * alto);
    c.width = inteiro.width;
    // Uns pontos a mais cobrem a emenda com a faixa de baixo.
    c.height = Math.ceil((i + 1) * alto) - y + 4;
    c.getContext('2d')!.drawImage(inteiro, 0, -y);
    Object.assign(c.style, {
      position: 'absolute',
      top: `${(y / inteiro.height) * 100}%`,
      [ida ? 'right' : 'left']: '0',
      width: `${(1 + FRANJA) * 100}%`,
      maxWidth: 'none',
      height: `${(c.height / inteiro.height) * 100}%`,
      willChange: 'transform',
    });
    capa.append(c);
    return c;
  });
  document.body.append(capa);
  /** `reverse` é o mesmo caminho de trás para a frente. */
  const passar = (direction: PlaybackDirection) => {
    const [largo, alta] = [innerWidth * (1 + FRANJA) * 1.02, innerHeight / FAIXAS];
    const tudo = PUXA + ONDULA;
    const duration = direction === 'reverse' ? TRAZ : tudo;
    const andam = faixas.map((c, i) => {
      // O pé de cada faixa acompanha o topo da de baixo: o pano entorta sem rasgar.
      const quadros = Array.from({ length: QUADROS + 1 }, (_, q) => {
        const [x, pe] = [i, i + 1].map(n => (ida ? 1 : -1) * largo * andou((q / QUADROS) * tudo, n / FAIXAS));
        return { transform: `matrix(1, 0, ${(pe - x) / alta}, 1, ${x}, 0)` };
      });
      c.style.transformOrigin = '0 0';
      return c.animate(quadros, { duration, direction, fill: 'both' }).finished;
    });
    return Promise.race([Promise.allSettled(andam), espera(duration + 600)]);
  };
  return {
    /** O vento traz o lençol de fora até cobrir a tela. */
    trazer: () => passar('reverse'),
    /** Leva embora. */
    async puxar() {
      await passar('normal');
      capa.remove();
    },
    /** O pano de verdade já está por baixo, igual: este só deixa de aparecer. */
    async sumir() {
      const some = capa.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'both' }).finished;
      await Promise.race([some.catch(() => {}), espera(900)]);
      capa.remove();
    },
  };
}
