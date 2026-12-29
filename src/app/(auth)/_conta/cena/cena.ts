import { ehNoite, type Ceu } from '@/lib/auth/ceu';

import { carregarLogo, desenharNoPano } from './etiqueta';
import { desenharFolhas } from './folhas';
import { fotografar, recortar } from './foto';
import { entreLuzes, luzDe, ondeCai, saltaAosOlhos, type Janela, type Luz } from './luz';
import { medirPagina, type Medidas } from './medidas';
import { criarOnda, type Onda } from './onda';
import { criarPlaca } from './placa';
import { CHEGADA, criarRelevo } from './relevo';
import { criarVento, QUADRO_DO_VENTO } from './vento';

/**
 * A cena das telas de conta: a página é um lençol de malha na luz da janela.
 * Trocar de passo é um sopro de vento: uma onda atravessa o pano, desfia
 * o que estava escrito e tece o passo novo (cena/onda.ts). A luz é a do sol
 * de agora, onde a pessoa está. Só
 * decora: o formulário funciona sem ela. Chega depois da primeira pintura
 * (ligarCena.ts) e só gasta quadro quando algo se mexe.
 */
const LUZ_ANDA = 760;
/** De quanto em quanto tempo a luz acompanha o sol. */
const SOL_ANDA = 4000;
/** Quando ela muda de vez (anoiteceu, ou o lugar chegou), passa em tanto tempo. */
const CEU_PASSA = 1400;

export interface Opcoes {
  pagina: HTMLElement;
  /** Onde o sol está agora. */
  ceu: () => Ceu;
  /** Menos movimento: tudo aparece pronto. */
  calma: boolean;
  /** A primeira tela da visita: o lençol chega com o ar por baixo. */
  chegada: boolean;
  /** Aparelho fraco: menos pontos, sem vento e, ao primeiro atraso, pano parado. */
  fraco: boolean;
}
/** 1 vai para a frente, -1 volta, 0 troca sem a onda. */
export type Sentido = 1 | -1 | 0;
export type Cena = NonNullable<Awaited<ReturnType<typeof montar>>>;

const suave = (t: number) => t * t * (3 - 2 * t);
const entre = (a: number, b: number, t: number) => a + (b - a) * t;

function tela(classe: string, pagina: Element) {
  const c = document.createElement('canvas');
  c.className = classe;
  c.setAttribute('aria-hidden', 'true');
  pagina.append(c);
  return c;
}

export async function montar({ pagina, ceu, calma, chegada, fraco }: Opcoes) {
  const pano = tela('aut-pano', pagina);
  const placa = criarPlaca(pano);
  if (!placa) {
    pano.remove();
    return null;
  }
  const logo = await carregarLogo();

  placa.imagem('TF', desenharFolhas());
  let E = medirPagina(pagina);
  const raiz = document.documentElement;
  const luzAgora = () => luzDe(ceu(), ehNoite(raiz.dataset.ceu), raiz.classList.contains('dark'), E.largo);
  let luz = luzAgora();
  let relevo = criarRelevo(E, luz.dir);
  let dobras = relevo.dobrar();
  let assentado = relevo.assentar(dobras, E);
  let janela: Janela = [0, 0, 0, 0];
  let inclina = [0, 0];
  let qualidade = fraco ? 0.72 : 1;

  let viva = true;
  /** Aparelho que não dá conta: o pano fica parado e os passos trocam num fade. */
  let parado = false;
  let [quadro, antes] = [0, 0];
  let lentos = 0;
  let dedoVivo = false;
  let chega = chegada && !calma ? 0 : 1;
  let anda: { t: number; de: Janela; ate: Janela } | null = null;
  let onda: { t: number; corre: Onda; de: typeof assentado; ate: typeof assentado; fim?: () => void } | null = null;
  let passa: { t: number; de: Luz } | null = null;
  let foto: { imagem: HTMLCanvasElement; onde: Medidas } | null = null;

  const densidade = () => {
    const dpr = devicePixelRatio || 1;
    const teto = Math.min(dpr, E.largo ? 2 : 1.75) * E.z * qualidade;
    // Monitor grande de ponto graúdo: menos pontos que os da tela aparece borrado.
    const largos = dpr < 1.5 ? 5e6 : 2.6e6;
    const pontos = E.largo ? largos : 1.1e6;
    return Math.min(teto, qualidade * Math.sqrt(pontos / (E.W * E.H)));
  };
  function vestir() {
    passa = null;
    luz = luzAgora();
    if (!anda) janela = ondeCai(E, luz.escuro, noFim());
    placa!.vestir(E, relevo, luz, densidade());
    placa!.imagem('TE', desenharNoPano(E, logo, densidade(), luz.escuro));
  }
  const noFim = () => (pagina.dataset.passo === 'fim' ? E.forma : undefined);
  /** O tamanho mudou: grade nova, com as mesmas dobras. */
  function refazer(novas = medirPagina(pagina)) {
    const igual = novas.W === E.W && novas.H === E.H && novas.V === E.V;
    E = novas;
    if (!igual) {
      relevo = criarRelevo(E, luzAgora().dir);
      dobras = relevo.dobrar();
      dedoVivo = false;
    }
    vestir();
  }

  function mostrar(comRelevo = true) {
    if (comRelevo) {
      relevo.compor(assentado, chega);
      placa!.relevo(relevo);
    }
    const falta = (1 - chega) ** 3;
    const [x, y, w, h] = janela;
    const [gx, gy] = inclina;
    const d = luz.dir;
    placa!.lencol(
      [x + (gx - falta * 0.55) * E.V, y + (gy - falta * 0.42) * E.V, w, h],
      [d[0] + gx * 1.6, d[1] + gy * 1.6, d[2]],
    );
  }

  // ── Quadros: só quando há o que mexer ──
  function acorda() {
    if (viva && !quadro && !document.hidden) quadro = requestAnimationFrame(passar);
  }
  function passar(agora: number) {
    quadro = 0;
    const venta = !calma && !parado && !fraco && !('teclado' in pagina.dataset) && vento.sopra(agora);
    const soVento = !onda && !dedoVivo && chega === 1 && !anda && !passa;
    if (soVento && venta && antes && agora - antes < QUADRO_DO_VENTO) return acorda();
    const real = antes ? agora - antes : 16;
    const ms = Math.min(50, real);
    antes = agora;
    // No passo do vento, 33 ms por quadro é o combinado, não atraso.
    vigiar(soVento ? real - 17 : real);
    if (venta) placa!.vento(vento.anda(ms));
    let pele = false;
    if (onda) {
      onda.t = Math.min(1, onda.t + ms / onda.corre.ms);
      soprar();
      pele = true;
    }
    if (dedoVivo) {
      dedoVivo = relevo.relaxar(ms / 1000);
      pele = true;
    }
    if (chega < 1) {
      chega = Math.min(1, chega + ms / CHEGADA);
      pele = true;
    }
    if (anda) {
      anda.t = Math.min(1, anda.t + ms / LUZ_ANDA);
      const { de, ate, t } = anda;
      janela = de.map((v, i) => entre(v, ate[i], suave(t))) as Janela;
    }
    if (passa) {
      passa.t = Math.min(1, passa.t + ms / CEU_PASSA);
      luz = entreLuzes(passa.de, luzAgora(), suave(passa.t));
      placa!.iluminar(luz);
    }
    if (pele || anda || passa || venta) mostrar(pele);
    if (passa?.t === 1) passa = null;
    if (anda?.t === 1) anda = null;
    if (onda?.t === 1) assentar();
    if (venta || dedoVivo || chega < 1 || onda || anda || passa) acorda();
    else antes = 0;
  }
  /** Quadros atrasados seguidos: menos pontos e, no limite, o pano parado. */
  function vigiar(ms: number) {
    // Quanto pior o atraso, mais pesa: 33, 50 e 100 ms.
    const peso = [32, 50, 100, 100].filter(limite => ms > limite).length;
    lentos = peso ? lentos + peso : Math.max(0, lentos - 1);
    if (onda ? lentos < 7 : lentos < 14) return;
    lentos = 0;
    if (onda) {
      // Larga a onda: o passo novo aparece inteiro, e os próximos entram no fade do CSS.
      onda.t = 1;
      parado = true;
      delete pagina.dataset.troca;
      return;
    }
    if (qualidade > 0.6 && !fraco) qualidade *= 0.72;
    else {
      parado = true;
      chega = 1;
      dedoVivo = false;
      relevo.esquecerDedo();
    }
    vestir();
    mostrar();
  }

  // ── A onda ──
  function soprar() {
    if (!onda) return;
    const { t, corre, de, ate } = onda;
    placa!.onda(corre.pano(t));
    // As dobras se arrumam em volta do passo novo enquanto o vento passa.
    const k = suave(t);
    for (const parte of ['h', 'calma'] as const) {
      const [a, b, c] = [de[parte], ate[parte], assentado[parte]];
      for (let i = 0; i < c.length; i++) c[i] = a[i] + (b[i] - a[i]) * k;
    }
  }
  function assentar() {
    if (!onda) return;
    const { fim } = onda;
    assentado = onda.ate;
    onda = null;
    foto = null;
    placa!.onda(null);
    delete pagina.dataset.virando;
    mostrar();
    fim?.();
  }
  /** Quem já digita não espera os fios. */
  const digitou = () => {
    if (onda) onda.t = 1;
  };
  const nitidez = () => Math.min(devicePixelRatio || 1, 2);
  /** O texto antigo no tamanho da página de agora, que pode ter mudado com o passo. */
  function naMedida(imagem: HTMLCanvasElement) {
    const [w, h] = [E.W, E.H].map(v => Math.round(v * E.z * nitidez()));
    if (Math.abs(imagem.width - w) < 2 && Math.abs(imagem.height - h) < 2) return imagem;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(imagem, 0, 0);
    return c;
  }

  // ── Início ──
  refazer();
  mostrar();
  pagina.dataset.cena = '';
  acorda();

  let espera: ReturnType<typeof setTimeout> | undefined;
  const mudou = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!viva) return;
      assentar();
      refazer();
      assentado = relevo.assentar(dobras, E);
      mostrar();
    }, 60);
  };
  const tamanho = new ResizeObserver(([{ target }]) => {
    const e = target as HTMLElement;
    const [w, h] = e === pagina ? [E.W, E.H] : [E.etiqueta.w, E.etiqueta.h];
    if (Math.abs(e.offsetWidth - w * E.z) > 1 || Math.abs(e.offsetHeight - h * E.z) > 1) mudou();
  });
  tamanho.observe(pagina);
  /** A luz acompanha o sol; se mudou de vez, passa aos poucos. */
  function clarear() {
    if (document.hidden || onda || anda || passa) return;
    const [de, nova] = [luz, luzAgora()];
    if (nova.escuro !== de.escuro) vestir();
    luz = nova;
    if (!calma && !parado && saltaAosOlhos(de, nova)) {
      passa = { t: 0, de };
      luz = entreLuzes(de, nova, 0);
      acorda();
    }
    placa!.iluminar(luz);
    mostrar(false);
  }
  const tema = new MutationObserver(clarear);
  tema.observe(raiz, { attributeFilter: ['class', 'data-ceu'] });
  const sol = setInterval(clarear, SOL_ANDA);

  const parar = new AbortController();
  const { signal } = parar;
  const vento = criarVento(acorda, signal);
  document.addEventListener(
    'visibilitychange',
    () => {
      antes = 0;
      vento.mexeu();
      acorda();
    },
    { signal },
  );
  pano.addEventListener(
    'webglcontextlost',
    e => {
      e.preventDefault();
      desmontar();
    },
    { signal },
  );
  pagina.addEventListener('input', digitou, { signal });
  if (!calma) ouvir();

  /** O dedo e o mouse afundam o pano; inclinar o celular move a luz. */
  function ouvir() {
    let u: [number, number] | null = null;
    const aperta = (e: { clientX: number; clientY: number }, forca: number) => {
      if (parado || onda) return;
      const r = pagina.getBoundingClientRect();
      const [x, y] = [(e.clientX - r.left) / E.z, (e.clientY - r.top) / E.z];
      const [vx, vy] = u ? [x - u[0], y - u[1]] : [0, 0];
      u = [x, y];
      const f = (E.largo ? 52 : 44) * forca * (0.45 + 0.55 * relevo.folga(assentado.calma, x, y));
      relevo.apertar(x, y, f, vx, vy);
      dedoVivo = true;
      acorda();
    };
    const op: AddEventListenerOptions = { signal, passive: true };
    window.addEventListener(
      'pointerdown',
      e => {
        u = null;
        aperta(e, 1);
        aperta(e, 1);
      },
      op,
    );
    window.addEventListener(
      'pointermove',
      e => void (e.pointerType === 'mouse' && aperta(e, e.buttons ? 1 : 0.62)),
      op,
    );
    window.addEventListener('touchmove', e => void (e.touches[0] && aperta(e.touches[0], 1)), op);
    document.documentElement.addEventListener('pointerleave', () => (u = null), op);

    let base: [number, number] | null = null;
    window.addEventListener(
      'deviceorientation',
      ({ gamma, beta }) => {
        if (gamma === null || beta === null || parado || onda || chega < 1 || anda) return;
        base ??= [gamma, beta];
        const g = [gamma - base[0], beta - base[1]];
        const alvo = [Math.max(-0.07, Math.min(0.07, g[0] * 0.0035)), Math.max(-0.05, Math.min(0.05, g[1] * 0.003))];
        base = [base[0] + g[0] * 0.004, base[1] + g[1] * 0.004];
        if (Math.abs(alvo[0] - inclina[0]) + Math.abs(alvo[1] - inclina[1]) < 0.0022) return;
        inclina = inclina.map((v, i) => v + (alvo[i] - v) * 0.3);
        mostrar(false);
      },
      op,
    );
  }

  function desmontar() {
    if (!viva) return;
    viva = false;
    cancelAnimationFrame(quadro);
    clearTimeout(espera);
    clearInterval(sol);
    parar.abort();
    tamanho.disconnect();
    tema.disconnect();
    placa!.soltar();
    pano.remove();
    for (const d of ['cena', 'virando', 'troca']) delete pagina.dataset[d];
  }

  /** A onda entre o que está escrito e o pano vazio: tira o texto ou o traz. */
  function ventar(ida: boolean, tira: boolean) {
    if (!viva || calma || parado) return Promise.resolve(viva);
    assentar();
    const { ms, pano: vai } = criarOnda(E, Math.max(0, -pagina.getBoundingClientRect().top) / E.z, ida);
    const texto = fotografar(pagina, nitidez());
    const nada = document.createElement('canvas');
    placa!.imagem('TX', tira ? texto : nada);
    placa!.imagem('TN', tira ? nada : texto);
    pagina.dataset.virando = ida ? 'ida' : 'volta';
    // Sem passo novo atrás, a onda para assim que o último fio some.
    const corre: Onda = tira ? { ms: ms * 0.46, pano: t => vai(t * 0.78) } : { ms, pano: vai };
    const agora = { h: assentado.h.slice(), calma: assentado.calma.slice() };
    return new Promise<boolean>(pronto => {
      onda = { t: 0, corre, de: agora, ate: agora, fim: () => pronto(true) };
      soprar();
      antes = 0;
      acorda();
    });
  }

  /** O pano como está, no pedaço que se vê. */
  function retrato() {
    if (!viva || calma || (parado && fraco)) return null;
    mostrar(false);
    return recortar(pano, pagina);
  }

  return {
    retrato,
    /** Sai para a loja: o mesmo vento, sem passo novo para tecer. */
    levar: (ida: boolean) => ventar(ida, true),
    /** Chegou da loja: o pano está vazio e o vento traz o que vai escrito. */
    tecer: () => void ventar(true, false),
    /** Antes de a página trocar: guarda o que está escrito nela. */
    fotografar() {
      if (!viva || parado || calma) return;
      assentar();
      foto = { imagem: fotografar(pagina, nitidez()), onde: medirPagina(pagina) };
    },
    /** Depois de a página trocar, antes de ela aparecer. */
    trocar(sentido: Sentido) {
      if (!viva) return;
      chega = 1;
      const velha = foto;
      foto = null;
      inclina = [0, 0];
      const janelaDeAntes = janela;
      const venta = velha && sentido !== 0 && !parado;
      // Marcada já aqui: o campo novo não entra no meio de uma transição.
      if (venta) pagina.dataset.virando = sentido > 0 ? 'ida' : 'volta';
      const de = assentado;
      refazer();
      const ate = relevo.assentar(dobras, E);
      assentado = ate;
      janela = janelaDeAntes;
      if (venta) {
        pagina.dataset.troca = 'onda';
        const topo = Math.max(0, -pagina.getBoundingClientRect().top) / E.z;
        // Se a página mudou de tamanho, a grade é outra e as dobras já nascem no lugar.
        const deOnde = de.h.length === ate.h.length ? de : ate;
        onda = { t: 0, corre: criarOnda(E, topo, sentido > 0), de: deOnde, ate };
        assentado = { h: ate.h.slice(), calma: ate.calma.slice() };
        placa!.imagem('TX', naMedida(velha.imagem));
        placa!.imagem('TN', naMedida(fotografar(pagina, nitidez())));
        placa!.onda(null, velha.onde.etiqueta);
        soprar();
        antes = 0;
        acorda();
      } else {
        delete pagina.dataset.troca;
      }
      mostrar();
      const cai = ondeCai(E, luz.escuro, noFim());
      if (calma || parado) {
        janela = cai;
        mostrar(false);
      } else if (cai.some((v, i) => Math.abs(v - janela[i]) > 1)) {
        anda = { t: 0, de: janela, ate: cai };
        acorda();
      }
    },
    desmontar,
  };
}
