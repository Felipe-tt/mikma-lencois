import { cobrir, espera, naTela } from './lencol.client';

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
  /** O contrário: o que está escrito chega em fios e se tece no pano vazio. */
  tecer(): void;
  /** O lençol como está agora, só a parte à vista. */
  retrato(): HTMLCanvasElement | null;
}

const DAS_CONTAS = /^\/(entrar|cadastro|confirmar-|redefinir-senha)/;
/** Rota que não chega: o formulário volta a aparecer. */
const DESISTE = 6000;

/** Espera a página nova entrar no lugar da de conta e ser pintada. */
async function chegou() {
  const ate = Date.now() + DESISTE;
  while (naTela() && Date.now() < ate) await espera(24);
  await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
}

let vento: Vento | null = null;
let avisar: ((v: Vento) => void) | null = null;
/** A próxima cena que montar (entrada.client.ts espera por ela). */
export const proximoVento = () => new Promise<Vento>(r => (avisar = r));

let saindo = false;

async function descobrir(pano: HTMLCanvasElement, ida: boolean) {
  const lencol = cobrir(pano, ida);
  await chegou();
  await lencol.puxar();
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
  avisar?.(v);
  avisar = null;
  trajetos()?.addEventListener('navigate', voltouNoNavegador);
  return () => {
    if (vento !== v) return;
    vento = null;
    trajetos()?.removeEventListener('navigate', voltouNoNavegador);
  };
}
