/**
 * A saída das telas de conta para a loja: o vento leva o que está escrito e
 * depois puxa o lençol inteiro para fora, com a loja já montada por baixo.
 * Uma cópia do lençol fica por cima da página durante a troca, então a rota
 * nova pode demorar um pouco sem piscar. Sem a cena (celular fraco, menos
 * movimento), a página troca na hora.
 */
export interface Vento {
  /** O texto desfia e some. Resolve quando o pano está vazio; false se a cena está parada. */
  levar(ida: boolean): Promise<boolean>;
  /** O lençol como está agora, só a parte à vista. */
  retrato(): HTMLCanvasElement | null;
}

const DAS_CONTAS = /^\/(entrar|cadastro|confirmar-|redefinir-senha)/;
/** Rota que não chega: o formulário volta a aparecer. */
const DESISTE = 6000;
const PUXA = 700;
/** Faixas em que o lençol sai. */
const FAIXAS = 40;
/** Diferença de tempo entre a primeira parte do pano a sair e a última. */
const ONDULA = 330;
const QUADROS = 30;
/** Quanto a franja de fios passa da tela, em fração da largura. */
const FRANJA = 0.34;

const espera = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** A rota de onde se saiu pode continuar guardada no documento, escondida. */
const naTela = () =>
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
 * Põe o lençol por cima de tudo, em faixas. Devolve quem o puxa para fora:
 * cada faixa sai num tempo, e o pano ondula enquanto vai. Só mexe em
 * transform, então segue liso mesmo com a página nova ainda montando.
 */
function cobrir(pano: HTMLCanvasElement, ida: boolean) {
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
    // Um ponto a mais cobre a emenda com a faixa de baixo.
    c.height = Math.ceil((i + 1) * alto) - y + 1;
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
  return async () => {
    const [largo, alta] = [innerWidth * (1 + FRANJA) * 1.02, innerHeight / FAIXAS];
    const tudo = PUXA + ONDULA;
    const saem = faixas.map((c, i) => {
      // O pé de cada faixa acompanha o topo da de baixo: o pano entorta sem rasgar.
      const quadros = Array.from({ length: QUADROS + 1 }, (_, q) => {
        const [x, pe] = [i, i + 1].map(n => (ida ? 1 : -1) * largo * andou((q / QUADROS) * tudo, n / FAIXAS));
        return { transform: `matrix(1, 0, ${(pe - x) / alta}, 1, ${x}, 0)` };
      });
      c.style.transformOrigin = '0 0';
      return c.animate(quadros, { duration: tudo, fill: 'both' }).finished;
    });
    await Promise.race([Promise.allSettled(saem), espera(tudo + 600)]);
    capa.remove();
  };
}

/** Espera a página nova entrar no lugar da de conta e ser pintada. */
async function chegou() {
  const ate = Date.now() + DESISTE;
  while (naTela() && Date.now() < ate) await espera(24);
  await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

let vento: Vento | null = null;
let saindo = false;

async function descobrir(pano: HTMLCanvasElement, ida: boolean) {
  const puxar = cobrir(pano, ida);
  await chegou();
  await puxar();
}

/** Troca de página com o vento. `ida`: segue em frente; senão, está voltando. */
export async function sairCom(navegar: () => void, ida: boolean) {
  if (saindo) return;
  const v = vento;
  const pagina = naTela();
  if (!v || !pagina) return navegar();
  saindo = true;
  try {
    pagina.dataset.saindo = '';
    const levou = await Promise.race([v.levar(ida), espera(1200).then(() => false)]);
    const pano = levou ? v.retrato() : null;
    const fim = pano && descobrir(pano, ida);
    navegar();
    await (fim ?? chegou());
  } finally {
    delete pagina.dataset.saindo;
    saindo = false;
  }
}

interface Trajeto extends Event {
  navigationType: string;
  hasUAVisualTransition?: boolean;
  destination: { url: string; sameDocument: boolean };
}
const trajetos = () => (window as { navigation?: EventTarget }).navigation;

/** O voltar do navegador: a página some na hora, mas o lençol ainda é puxado. */
function voltouNoNavegador(e: Event) {
  const { navigationType, hasUAVisualTransition, destination } = e as Trajeto;
  if (saindo || navigationType !== 'traverse' || hasUAVisualTransition || !destination.sameDocument) return;
  if (DAS_CONTAS.test(new URL(destination.url).pathname)) return;
  const pano = vento?.retrato();
  if (!pano) return;
  saindo = true;
  void descobrir(pano, false).finally(() => {
    saindo = false;
  });
}

/** A cena se apresenta quando monta; devolve quem a tira. */
export function registrarVento(v: Vento) {
  vento = v;
  trajetos()?.addEventListener('navigate', voltouNoNavegador);
  return () => {
    if (vento !== v) return;
    vento = null;
    trajetos()?.removeEventListener('navigate', voltouNoNavegador);
  };
}
