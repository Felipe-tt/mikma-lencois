import type { Periodo } from '@/lib/auth/saudacao';

import { carregarLogo, desenharNoPano } from './etiqueta';
import { desenharFolhas } from './folhas';
import { fotografar } from './foto';
import { luzDe, ondeCai, type Janela } from './luz';
import { medirPagina, type Medidas } from './medidas';
import { criarPlaca } from './placa';
import { ARRANJOS, CHEGADA, criarRelevo } from './relevo';
import { criarVento, QUADRO_DO_VENTO } from './vento';
import { criarFolha } from './virada';

/**
 * A cena das telas de conta: a página é um lençol de malha na luz da janela.
 * Trocar de passo vira a folha de cima, com o passo antigo impresso nela, e
 * o novo já está no lençol de baixo; voltar traz a folha de volta. Só
 * decora: o formulário funciona sem ela. Chega depois da primeira pintura
 * (ligarCena.ts) e só gasta quadro quando algo se mexe.
 */
/** Quanto a folha leva para virar e quanto o amassado miúdo leva para sumir. */
const VIRADA = { celular: 820, mesa: 900 };
const ASSENTAR = 620;
const LUZ_ANDA = 760;

export interface Opcoes {
  pagina: HTMLElement;
  periodo: Periodo;
  /** Menos movimento: tudo aparece pronto. */
  calma: boolean;
  /** A primeira tela da visita: o lençol chega com o ar por baixo. */
  chegada: boolean;
}
/** 1 vai para a frente, -1 volta, 0 troca sem virar a folha. */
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

export async function montar({ pagina, periodo, calma, chegada }: Opcoes) {
  const pano = tela('aut-pano', pagina);
  /** Durante a virada: o lençol de baixo, parado, e a folha passa por cima da página. */
  const debaixo = tela('aut-pano aut-debaixo', pagina);
  const placa = criarPlaca(pano);
  if (!placa) {
    pano.remove();
    debaixo.remove();
    return null;
  }
  const serifada = getComputedStyle(pagina.querySelector('.aut-titulo') ?? pagina).fontFamily;
  const [logo] = await Promise.all([carregarLogo(), document.fonts.load(`20px ${serifada}`, 'Mã').catch(() => [])]);

  placa.imagem('TF', desenharFolhas());
  let E = medirPagina(pagina);
  let escuro = false;
  let luz = luzDe(periodo, false, E.largo);
  let relevo = criarRelevo(E, luz.dir);
  let arranjo = 0;
  /** Os arranjos já calculados nesta grade: o de agora e o próximo. */
  const prontos = new Map<number, Float32Array>();
  const dobras = (v: number) => {
    const d = prontos.get(v) ?? relevo.dobrar(v);
    prontos.set(v, d);
    return d;
  };
  let assentado = relevo.assentar(dobras(arranjo), E);
  let miudo: Float32Array | null = null;
  let janela: Janela = [0, 0, 0, 0];
  let inclina = [0, 0];
  let qualidade = 1;

  let viva = true;
  /** Aparelho que não dá conta: o pano fica parado e os passos trocam num fade. */
  let parado = false;
  let [quadro, antes] = [0, 0];
  let lentos = 0;
  let dedoVivo = false;
  let aquecida = false;
  let chega = chegada && !calma ? 0 : 1;
  let resto = 0;
  let anda: { t: number; de: Janela; ate: Janela } | null = null;
  let virando: {
    t: number;
    ida: boolean;
    ms: number;
    folha: ReturnType<typeof criarFolha>;
    depois: typeof assentado;
  } | null = null;
  let foto: { imagem: HTMLCanvasElement; onde: Medidas } | null = null;

  const densidade = () => {
    const teto = Math.min(devicePixelRatio || 1, E.largo ? 2 : 1.75) * qualidade;
    return Math.min(teto, Math.sqrt((E.largo ? 2.6e6 : 1.1e6) / (E.W * E.H)));
  };
  function vestir() {
    escuro = document.documentElement.classList.contains('dark');
    luz = luzDe(periodo, escuro, E.largo);
    if (!anda) janela = ondeCai(E, escuro, noFim());
    placa!.vestir(E, relevo, luz, densidade());
    placa!.marca(!E.largo);
    placa!.imagem('TE', desenharNoPano(E, logo, densidade(), escuro, serifada));
  }
  const noFim = () => (pagina.dataset.passo === 'fim' ? E.forma : undefined);
  /** As próximas dobras ficam prontas numa hora vaga: o toque não espera a conta. */
  function adiantar() {
    const conta = () => {
      if (!viva || virando) return;
      dobras((arranjo + 1) % ARRANJOS);
      miudo ??= relevo.amassado();
      if (aquecida || parado || calma) return;
      // A primeira folha sai já aqui, por baixo do lençol: a placa de vídeo
      // prepara tudo agora, e não no toque.
      aquecida = true;
      placa!.folha(criarFolha({ W: E.W, topo: 0, pe: E.V, largo: E.largo }).mover(0.3), janela, olho());
      mostrar(false);
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(conta, { timeout: 2000 });
    else setTimeout(conta, 300);
  }
  /** O tamanho mudou: grade nova, com as mesmas dobras. */
  function refazer(novas = medirPagina(pagina)) {
    const igual = novas.W === E.W && novas.H === E.H && novas.V === E.V;
    E = novas;
    if (!igual) {
      relevo = criarRelevo(E, luzDe(periodo, document.documentElement.classList.contains('dark'), E.largo).dir);
      prontos.clear();
      miudo = null;
      dedoVivo = false;
    }
    vestir();
  }

  function mostrar(comRelevo = true) {
    if (comRelevo) {
      relevo.compor(assentado, miudo, resto * resto, chega);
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
    const venta = !calma && !parado && vento.sopra(agora);
    const soVento = !virando && !dedoVivo && chega === 1 && resto === 0 && !anda;
    if (soVento && venta && antes && agora - antes < QUADRO_DO_VENTO) return acorda();
    const real = antes ? agora - antes : 16;
    const ms = Math.min(50, real);
    antes = agora;
    // No passo do vento, 33 ms por quadro é o combinado, não atraso.
    vigiar(soVento ? real - 17 : real);
    if (venta) placa!.vento(vento.anda(ms));
    if (virando) {
      virando.t += ms / virando.ms;
      if (virando.t < 1) placa!.folha(virando.folha.mover(virando.ida ? virando.t : 1 - virando.t), janela, olho());
      else pousar();
      acorda();
      return;
    }
    let pele = false;
    if (dedoVivo) {
      dedoVivo = relevo.relaxar(ms / 1000);
      pele = true;
    }
    if (chega < 1) {
      chega = Math.min(1, chega + ms / CHEGADA);
      pele = true;
    }
    if (resto > 0) {
      resto = Math.max(0, resto - ms / ASSENTAR);
      pele = true;
    }
    if (anda) {
      anda.t = Math.min(1, anda.t + ms / LUZ_ANDA);
      const { de, ate, t } = anda;
      janela = de.map((v, i) => entre(v, ate[i], suave(t))) as Janela;
    }
    if (pele || anda || venta) mostrar(pele);
    if (anda?.t === 1) anda = null;
    if (venta || dedoVivo || chega < 1 || resto > 0 || anda) acorda();
    else antes = 0;
  }
  /** Quadros atrasados seguidos: menos pontos e, no limite, o pano parado. */
  function vigiar(ms: number) {
    // Quanto pior o atraso, mais pesa: 33, 50 e 100 ms.
    const peso = [32, 50, 100, 100].filter(limite => ms > limite).length;
    lentos = peso ? lentos + peso : Math.max(0, lentos - 1);
    if (virando ? lentos < 7 : lentos < 14) return;
    lentos = 0;
    if (virando) {
      // Larga a folha: o passo novo termina de entrar no fade do CSS.
      virando.t = 1;
      parado = true;
      delete pagina.dataset.troca;
      return;
    }
    if (qualidade > 0.6) qualidade *= 0.72;
    else {
      parado = true;
      chega = 1;
      resto = 0;
      dedoVivo = false;
      relevo.esquecerDedo();
    }
    vestir();
    mostrar();
  }

  // ── A folha ──
  const olho = (): [number, number] => {
    const topo = Math.max(0, -pagina.getBoundingClientRect().top);
    return [E.W / 2, topo + E.V / 2];
  };
  function pousar() {
    if (!virando) return;
    assentado = virando.depois;
    virando = null;
    delete pagina.dataset.virando;
    debaixo.width = debaixo.height = 0;
    foto = null;
    resto = parado ? 0 : 1;
    refazer();
    mostrar();
    adiantar();
  }
  /** Quem já digita não espera a folha deitar. */
  const digitou = () => {
    if (virando && !virando.ida) pousar();
  };

  function virar(ida: boolean, velha: NonNullable<typeof foto>) {
    miudo ??= relevo.amassado();
    const topo = olho()[1] - E.V / 2;
    const pe = Math.min(E.H, topo + innerHeight);
    const agora = relevo.assentar(dobras(arranjo), velha.onde);
    prontos.delete(arranjo);
    arranjo = (arranjo + 1) % ARRANJOS;
    const depois = relevo.assentar(dobras(arranjo), E);
    const folha = criarFolha({ W: E.W, topo, pe, largo: E.largo });
    // O que fica embaixo é uma imagem parada; o passo antigo só vai nela na volta.
    relevo.compor(ida ? depois : agora, ida ? miudo : null, 1, 1);
    placa!.relevo(relevo);
    placa!.lencol(janela);
    debaixo.width = pano.width;
    debaixo.height = pano.height;
    const x = debaixo.getContext('2d')!;
    x.drawImage(pano, 0, 0);
    if (!ida) x.drawImage(velha.imagem, 0, 0, velha.onde.W * densidade(), velha.onde.H * densidade());
    placa!.imagem('TX', ida ? naMedida(velha.imagem) : fotografar(pagina, nitidez()));
    relevo.compor(ida ? agora : depois, ida ? null : miudo, 1, 1);
    placa!.relevo(relevo);
    virando = { t: 0, ida, ms: E.largo ? VIRADA.mesa : VIRADA.celular, folha, depois };
    placa!.folha(folha.mover(ida ? 0 : 1), janela, olho());
    antes = 0;
    acorda();
  }
  const nitidez = () => Math.min(devicePixelRatio || 1, 2);
  /** A folha tem o tamanho da página de agora, que pode ter mudado com o passo. */
  function naMedida(imagem: HTMLCanvasElement) {
    const [w, h] = [Math.round(E.W * nitidez()), Math.round(E.H * nitidez())];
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
  adiantar();
  acorda();

  let espera: ReturnType<typeof setTimeout> | undefined;
  const mudou = () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!viva || virando) return;
      refazer();
      assentado = relevo.assentar(dobras(arranjo), E);
      mostrar();
      adiantar();
    }, 60);
  };
  const tamanho = new ResizeObserver(([{ target }]) => {
    const e = target as HTMLElement;
    const [w, h] = e === pagina ? [E.W, E.H] : [E.etiqueta.w, E.etiqueta.h];
    if (Math.abs(e.offsetWidth - w) > 1 || Math.abs(e.offsetHeight - h) > 1) mudou();
  });
  tamanho.observe(pagina);
  const tema = new MutationObserver(() => {
    if (document.documentElement.classList.contains('dark') !== escuro) mudou();
  });
  tema.observe(document.documentElement, { attributeFilter: ['class'] });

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
  pagina.addEventListener('input', digitou, { signal });
  pano.addEventListener(
    'webglcontextlost',
    e => {
      e.preventDefault();
      desmontar();
    },
    { signal },
  );
  if (!calma) ouvir();

  /** O dedo e o mouse afundam o pano; inclinar o celular move a luz. */
  function ouvir() {
    let u: [number, number] | null = null;
    const aperta = (e: { clientX: number; clientY: number }, forca: number) => {
      if (parado || virando) return;
      const r = pagina.getBoundingClientRect();
      const [x, y] = [e.clientX - r.left, e.clientY - r.top];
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
        if (gamma === null || beta === null || parado || virando || chega < 1 || anda) return;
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
    parar.abort();
    tamanho.disconnect();
    tema.disconnect();
    placa!.soltar();
    pano.remove();
    debaixo.remove();
    for (const d of ['cena', 'virando', 'troca']) delete pagina.dataset[d];
  }

  return {
    /** Antes de a página trocar: guarda o que está escrito nela. */
    fotografar() {
      if (!viva || parado || calma) return;
      pousar();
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
      const vira = velha && sentido !== 0 && !parado;
      // Marcada já aqui: a foto do passo novo não pega campo no meio de uma transição.
      if (vira) pagina.dataset.virando = sentido > 0 ? 'ida' : 'volta';
      refazer();
      if (vira) {
        pagina.dataset.troca = 'folha';
        janela = janelaDeAntes;
        virar(sentido > 0, velha);
      } else {
        delete pagina.dataset.troca;
        assentado = relevo.assentar(dobras(arranjo), E);
        janela = janelaDeAntes;
        mostrar();
      }
      const ate = ondeCai(E, escuro, noFim());
      if (calma || parado) {
        janela = ate;
        mostrar(false);
      } else if (ate.some((v, i) => Math.abs(v - janela[i]) > 1)) {
        anda = { t: 0, de: janela, ate };
        acorda();
      }
    },
    desmontar,
  };
}
