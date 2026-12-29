import type { Periodo } from '@/lib/auth/saudacao';

import { comum, entre, total, tracar, type Campo, type Trecho } from './caminho';
import { criarDesenho } from './desenho';
import { criarFonte } from './letras';
import { criarLogo } from './logo';
import { luzDe, ondeCai, type Janela } from './luz';
import { criarLuzDaEtiqueta } from './luzDaEtiqueta';
import { criarMalha, type Malha, type Quadro } from './malha';
import { ouvirMao } from './mao';
import { achar, medirPagina } from './medidas';
import { criarMolas } from './molas';
import { criarNome } from './nome';

/**
 * A cena das telas de conta: um lençol de malha e uma linha só, que entra
 * pela barra, borda o logo na etiqueta, passa embaixo do campo e, no fim,
 * costura a etiqueta com o nome da cliente. Só decora: o formulário funciona
 * sem ela. Chega depois da primeira pintura (Moldura.tsx) e só gasta quadro
 * quando algo se mexe.
 */
const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const sai = (t: number) => 1 - (1 - t) ** 3;

/** Quanto o lençol fica amarrotado em cada passo: a linha estica um pouco mais a cada um. */
const AMARROTADO: Record<string, number> = { email: 1, enviado: 0.74, 'criar-senha': 0.66, fim: 0.2 };

interface Animacao {
  t0: number;
  ms: number;
  f: (v: number) => void;
  ok: () => void;
}

export interface Opcoes {
  pagina: HTMLElement;
  escuro: boolean;
  periodo: Periodo;
  /** Menos movimento: tudo aparece pronto. */
  calma: boolean;
  /** A primeira tela da visita: a linha entra e borda o logo. Depois, já está lá. */
  chegada: boolean;
}

export type Cena = Awaited<ReturnType<typeof montar>>;

function tela(classe: string, pai: Element) {
  const c = document.createElement('canvas');
  c.className = classe;
  c.setAttribute('aria-hidden', 'true');
  pai.append(c);
  return c;
}

export async function montar({ pagina, escuro, periodo, calma, chegada }: Opcoes) {
  const etiqueta = achar(pagina, '.aut-etiqueta');
  const corpo = achar(pagina, '.aut-corpo');
  const forma = achar(pagina, '.aut-forma');
  const cMalha = tela('aut-malha', achar(pagina, '.aut-tecido'));
  const cLogo = tela('aut-logo aut-logo-bordado', corpo);
  const cNome = tela('aut-nome', corpo);
  const cLuz = tela('aut-luz', corpo);
  const cLinha = tela('aut-linha', pagina);
  const cAgulha = tela('aut-linha', pagina);
  const x = cLinha.getContext('2d')!;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const fonte = criarFonte(pagina);
  const M = criarMolas(calma);

  const luz = luzDe(periodo, escuro);
  const iluminar = criarLuzDaEtiqueta(cLuz, luz);
  let janela: Janela = { x: 0, y: 0, w: 0, h: 0 };
  /** Quanto falta para a luz assentar: na chegada ela atravessa o lençol. */
  let correndo = 0;
  let lentos = 0;

  let malha: Malha | null = null;
  let viva = true;
  let quadro = 0;
  let antes = 0;
  let ultimo = 0;
  let panoVivo = true;
  let nomeSujo = true;
  let passoAtual = '';
  let campo: (Campo & { doNome: boolean }) | null = null;
  let caminho: Trecho[] = [];
  let ponta = 0;
  let viagem: object | null = null;
  let bordandoLogo = false;
  let toque = { t: -9, c: 0.5, f: 0 };
  let animacoes: Animacao[] = [];
  const onda = { p: -999, f: 0 };

  function acorda() {
    if (viva && !quadro && !document.hidden) quadro = requestAnimationFrame(passar);
  }
  const animar = (ms: number, f: (v: number) => void) =>
    new Promise<void>(ok => {
      if (calma || !viva) {
        f(1);
        ok();
      } else animacoes.push({ t0: performance.now(), ms, f, ok });
      acorda();
    });

  const nome = criarNome(cNome.getContext('2d')!, dpr, fonte, () => {
    nomeSujo = true;
    acorda();
  });
  const logo = criarLogo(cLogo, dpr);
  const desenharLinha = criarDesenho(x, cAgulha.getContext('2d')!, dpr, escuro, M, nome, logo);

  // ── Medidas ──
  let E = medirPagina(pagina);
  function medir(deUmaVez = false) {
    const { W, V } = E;
    E = medirPagina(pagina);
    // A janela da casa não anda quando a etiqueta muda de tamanho.
    if (!janela.w || W !== E.W || V !== E.V) janela = ondeCai(E, escuro);
    for (const [c, cw, ch] of [
      [cLinha, E.W, E.H],
      [cNome, E.etiqueta.w, E.etiqueta.h],
    ] as const) {
      const [pw, ph] = [Math.round(cw * dpr), Math.round(ch * dpr)];
      if (c.width !== pw) c.width = pw;
      if (c.height !== ph) c.height = ph;
      c.style.width = `${cw}px`;
      c.style.height = `${ch}px`;
    }
    nome.caber(E.nome, deUmaVez);
    malha?.lugares(E);
    void malha?.estender(E).then(() => {
      panoVivo = true;
      acorda();
    });
    panoVivo = true;
    nomeSujo = true;
  }

  // ── O caminho da linha ──
  function acharCampo() {
    const focado = document.activeElement;
    const el = focado?.matches('.aut-campo') && forma.contains(focado) ? focado : forma.querySelector('.aut-campo');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const p = pagina.getBoundingClientRect();
    return { x0: r.left - p.left, x1: r.right - p.left, y: r.bottom - p.top - 0.5, doNome: el.id === 'cad-nome' };
  }
  function tracarAgora() {
    campo = passoAtual === 'fim' ? null : acharCampo();
    const p = nome.inicio();
    let tipo: 'fim' | 'nome' | 'campo' = campo?.doNome ? 'nome' : 'campo';
    if (passoAtual === 'fim') tipo = 'fim';
    return tracar(E, { tipo, campo, inicio: E.naEtiqueta(p.x, p.y) });
  }
  async function viajar(novo: Trecho[], volta: number, ida: number) {
    const id = {};
    viagem = id;
    const c = Math.min(comum(caminho, novo), ponta);
    if (ponta > c + 1) {
      const de = ponta;
      await animar(volta, f => {
        if (id === viagem) ponta = entre(de, c, sai(f));
      });
      if (id !== viagem) return;
    }
    caminho = novo;
    const T = total(novo);
    const de = Math.min(c, T);
    M.agOp.alvo = 1;
    await animar(ida, f => {
      if (id === viagem) ponta = entre(de, T, suave(f));
    });
    if (id === viagem) viagem = null;
    acorda();
  }
  /** O campo mudou de lugar (recado de erro, outro campo em foco): a linha já aparece nele. */
  function acompanhar() {
    if (!viva || !passoAtual) return;
    if (viagem) {
      setTimeout(acompanhar, 200);
      return;
    }
    caminho = tracarAgora();
    ponta = total(caminho);
    acorda();
  }
  /** O foco foi para outro campo do mesmo passo. */
  function seguirFoco() {
    if (!viva || !passoAtual || passoAtual === 'fim') return;
    if (viagem) {
      setTimeout(seguirFoco, 200);
      return;
    }
    const novo = tracarAgora();
    if (comum(caminho, novo) < total(novo) - 1) void viajar(novo, 160, 420);
  }
  /** O lençol cede quando a linha puxa: uma onda de ar corre por baixo, uma vez. */
  const soprar = (forca: number, ms: number) =>
    animar(ms, f => {
      onda.p = entre(-260, E.H + 300, f);
      onda.f = f >= 1 ? 0 : forca * Math.sin(Math.PI * Math.min(1, f * 1.15)) ** 0.6 || 0;
      panoVivo = true;
    });

  // ── Quadro ──
  function comoEsta(): Quadro {
    const [dx, dy] = [correndo * E.V * 0.55, correndo * E.V * 0.42];
    return {
      amp: M.amp.v,
      tensao: M.tensao.v,
      dedo: { x: M.dedoX.v, y: M.dedoY.v, f: M.dedoF.v },
      campo: campo ? { ...campo, f: 0.5 + 0.7 * M.tensao.v - 0.4 * M.folga.v } : { x0: 0, x1: 0, y: -99, f: 0 },
      onda,
      janela: { ...janela, x: janela.x - dx, y: janela.y - dy },
    };
  }
  function desenharPano() {
    if (!panoVivo) return;
    const q = comoEsta();
    iluminar(E, q.janela);
    malha?.desenhar(q);
    panoVivo = false;
  }
  /** Quadros atrasados seguidos: desenha menos pixels e, no limite, deixa o pano parado. */
  function vigiar(ms: number) {
    lentos = ms > 34 ? lentos + 1 : Math.max(0, lentos - 1);
    if (!malha || lentos < 12) return;
    lentos = 0;
    if (malha.aliviar()) return;
    correndo = onda.f = 0;
    M.dedoF.v = M.dedoF.alvo = 0;
    malha.desenhar({ ...comoEsta(), amp: M.amp.alvo });
    malha.parar();
  }
  function passar(agora: number) {
    quadro = 0;
    const dt = Math.min(0.034, antes ? (agora - antes) / 1000 : 0.016);
    const s = agora / 1000;
    antes = agora;
    for (const a of animacoes) {
      const f = Math.max(0, Math.min(1, (agora - a.t0) / a.ms));
      a.f(f);
      if (f >= 1) a.ok();
    }
    animacoes = animacoes.filter(a => agora - a.t0 < a.ms);
    let vivo = animacoes.length > 0 || s - toque.t < 0.7;
    const molas = M.andar(dt);
    if (molas.pano) panoVivo = true;
    if (logo.andar(performance.now() + 6)) vivo = true;
    const mexeu = nome.andar(dt);
    if (mexeu || nomeSujo) nome.desenhar(E.etiqueta.w, E.etiqueta.h, campo?.doNome ?? false, mexeu);
    nomeSujo = mexeu;
    const agulhando = desenharLinha({ E, caminho, ponta, viajando: viagem !== null, bordandoLogo, toque, s });
    if (antes && malha && panoVivo) vigiar(agora - ultimo);
    ultimo = agora;
    desenharPano();
    if (vivo || molas.vivo || mexeu || agulhando || M.agulhaLonge()) acorda();
    else antes = 0;
  }

  // ── Início ──
  const fontes = document.fonts.load(fonte(100), 'Mã').catch(() => []);
  const pano = criarMalha(cMalha, luz).catch(() => null);
  await fontes;
  medir();
  await logo.preparar(E.logo.w).catch(() => {});
  malha = await pano;
  await malha?.estender(E);
  medir();
  if (malha) {
    malha.cronometrar(comoEsta());
    while (malha && malha.cronometrar(comoEsta()) > 24) if (!malha.aliviar()) malha = null; // fica o quadro parado
  }
  if (!malha) cMalha.remove();
  pagina.dataset.cena = '';

  function refazer() {
    if (!viva) return;
    if (viagem) {
      espera = setTimeout(refazer, 700);
      return;
    }
    medir(true);
    void logo.preparar(E.logo.w).then(acorda);
    acompanhar();
  }
  let espera: ReturnType<typeof setTimeout> | undefined;
  const mudou = new ResizeObserver(() => {
    const perto = (a: number, b: number) => Math.abs(a - b) < 1;
    const igual = perto(pagina.offsetWidth, E.W) && perto(pagina.offsetHeight, E.H);
    if (igual && perto(etiqueta.offsetHeight, E.etiqueta.h)) return;
    clearTimeout(espera);
    espera = setTimeout(refazer, 60);
  });
  mudou.observe(pagina);
  mudou.observe(etiqueta);

  const parar = new AbortController();
  const { signal } = parar;
  document.addEventListener('visibilitychange', acorda, { signal });
  if (!calma && malha) ouvirMao(pagina, M, acorda, signal);

  /** A linha entra pela barra, borda o logo na etiqueta e desce até o campo. */
  async function chegar() {
    const id = {};
    viagem = id;
    const novo = (caminho = tracarAgora());
    correndo = 1;
    void animar(1700, f => {
      correndo = 1 - sai(f);
      panoVivo = true;
    });
    void soprar(1, 1700);
    await animar(460, f => {
      if (id === viagem) ponta = entre(0, novo[0].L, suave(f));
    });
    if (logo.pronto() && E.logo.k) {
      bordandoLogo = id === viagem;
      if (bordandoLogo) pagina.dataset.bordando = '';
      await animar(1600, f => {
        logo.bordar(f < 1 ? f * 0.6 + suave(f) * 0.4 : 1);
        if (id !== viagem) bordandoLogo = false;
      });
      bordandoLogo = false;
      delete pagina.dataset.bordando;
    }
    if (id === viagem) await viajar(tracarAgora(), 0, 640);
  }

  async function passo(novo: string, volta = 210, ida = 620) {
    const abrindo = !passoAtual;
    const alturaAntes = E.etiqueta.h;
    passoAtual = novo;
    medir();
    M.amp.alvo = AMARROTADO[novo] ?? 0.86;
    M.folga.alvo = 0;
    const cresceu = E.etiqueta.h - alturaAntes;
    if (Math.abs(cresceu) > 2 && !calma && !abrindo) {
      // A etiqueta desenrola até o tamanho novo; as medidas de baixo já são as finais.
      const jeito = { duration: 420, easing: 'cubic-bezier(.3,.7,.2,1)' };
      corpo.animate({ height: [`${alturaAntes}px`, `${E.etiqueta.h}px`] }, jeito);
      etiqueta.animate({ bottom: [`${cresceu + 4}px`, '4px'] }, { ...jeito, pseudoElement: '::before' });
    }
    if (abrindo && chegada && !calma) return chegar();
    if (abrindo) {
      logo.bordar(1);
      caminho = tracarAgora();
      ponta = total(caminho);
      acorda();
      return;
    }
    void soprar(novo === 'fim' ? 0.8 : 0.42, 1100);
    return viajar(tracarAgora(), volta, ida);
  }

  return {
    passo,
    escrever: (n: string, imediato = false) => nome.escrever(n, imediato || calma),
    seguirFoco,
    /** Erro no campo: a linha afrouxa. Corrigiu, estica de novo. */
    frouxa(sim: boolean) {
      M.folga.alvo = sim ? 1 : 0;
      acompanhar();
    },
    /** A linha sente a tecla. */
    tecla(onde: number) {
      if (calma) return;
      toque = { t: performance.now() / 1000, c: Math.max(0.06, Math.min(0.94, onde)), f: 2.3 };
      acorda();
    },
    /** O fim: a linha estica, o lençol alisa e o último ponto fecha a etiqueta. */
    async fechar(quem: string, contaNova: boolean) {
      M.folga.alvo = 0;
      M.tensao.alvo = 1;
      if (!contaNova) nome.apressar();
      const costurar = contaNova ? passo('fim', 260, 1500) : passo('fim', 130, 400);
      nome.escrever(quem, calma);
      await costurar;
      pagina.dataset.costurada = '';
      M.agOp.alvo = 0;
      acorda();
    },
    desmontar() {
      viva = false;
      cancelAnimationFrame(quadro);
      clearTimeout(espera);
      parar.abort();
      mudou.disconnect();
      malha?.soltar();
      for (const c of [cMalha, cLogo, cNome, cLuz, cLinha, cAgulha]) c.remove();
      for (const d of ['cena', 'bordando', 'costurada']) delete pagina.dataset[d];
      for (const a of animacoes) a.ok();
    },
  };
}
