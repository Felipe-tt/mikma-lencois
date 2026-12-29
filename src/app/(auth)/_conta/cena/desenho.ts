import { dist, em, entre, pt, total, type Pt, type Trecho } from './caminho';
import { agulha, costura, fio, furo } from './fio';
import type { criarLogo } from './logo';
import type { MedidasDaCena } from './medidas';
import type { Molas } from './molas';
import type { criarNome } from './nome';

/** O estado da linha num quadro. */
interface Momento {
  E: MedidasDaCena;
  caminho: Trecho[];
  /** Quanto do caminho a linha já percorreu, em px. */
  ponta: number;
  viajando: boolean;
  bordandoLogo: boolean;
  toque: { t: number; c: number; f: number };
  /** Relógio do quadro, em segundos. */
  s: number;
}

const grossura = (E: MedidasDaCena) => (E.largo ? 1.22 : 1);

/** A tela da agulha cresce de tanto em tanto, para não trocar de tamanho a cada quadro. */
const DEGRAU = 96;

/**
 * A linha e a agulha por cima de tudo. São duas telas: a do caminho tem a
 * página inteira e só é refeita quando a linha anda; a da agulha é pequena,
 * acompanha a mão e é a única que muda a cada quadro do bordado.
 */
export function criarDesenho(
  xCaminho: CanvasRenderingContext2D,
  xAgulha: CanvasRenderingContext2D,
  dpr: number,
  escuro: boolean,
  M: Molas,
  nome: ReturnType<typeof criarNome>,
  logo: ReturnType<typeof criarLogo>,
) {
  const c = xAgulha.canvas;
  let [cw, ch] = [0, 0];
  /** Limpa a tela da agulha e a põe em volta destes pontos (nenhum: some). */
  function emVolta(...ps: Pt[]) {
    c.hidden = !ps.length;
    if (!ps.length) return;
    const [xs, ys] = [ps.map(p => p.x), ps.map(p => p.y)];
    const [l, t] = [Math.floor(Math.min(...xs)) - 12, Math.floor(Math.min(...ys)) - 12];
    const w = Math.ceil((Math.max(...xs) + 12 - l) / DEGRAU) * DEGRAU;
    const h = Math.ceil((Math.max(...ys) + 12 - t) / DEGRAU) * DEGRAU;
    if (w !== cw || h !== ch) {
      [cw, ch] = [w, h];
      c.width = w * dpr;
      c.height = h * dpr;
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    } else {
      xAgulha.setTransform(1, 0, 0, 1, 0, 0);
      xAgulha.clearRect(0, 0, c.width, c.height);
    }
    c.style.transform = `translate(${l}px, ${t}px)`;
    xAgulha.setTransform(dpr, 0, 0, dpr, -l * dpr, -t * dpr);
  }
  const pontaDaAgulha = (a: Pt, L: number) => pt(a.x + Math.cos(M.agA.v) * L, a.y + Math.sin(M.agA.v) * L);
  function linhaDoNome(E: MedidasDaCena, s: number) {
    // A agulha borda: acompanha o último ponto e, sem letra a fazer, descansa embaixo do nome.
    const p0 = nome.ponta();
    const p = E.naEtiqueta(p0.x, p0.y);
    const ativa = nome.bordando();
    const z = ativa ? Math.sin(s * 46) : 0;
    const { w, h, vies: v } = E.etiqueta;
    const pouso = nome.vazio()
      ? E.naEtiqueta(w * 0.62, nome.inicio().y + (E.largo ? 44 : 24))
      : E.naEtiqueta(w * (E.largo ? 0.84 : 0.8), h - v * 0.52);
    M.agX.alvo = ativa ? p.x + 9 + z * 3 : pouso.x;
    M.agY.alvo = ativa ? p.y + 6 + z * 4 : pouso.y;
    M.agA.alvo = ativa ? 0.62 : 0.06;
    const a = pt(M.agX.v, M.agY.v);
    const D = dist(p, a);
    const barriga = Math.min(26, 6 + D * 0.12);
    const c1 = ativa ? pt(entre(p.x, a.x, 0.2), p.y + barriga) : pt(p.x + D * 0.42, p.y + D * 0.1);
    const c2 = pt(a.x - barriga, a.y + barriga * 0.5);
    const curva: Trecho = { tipo: 'solta', a: p, b: a, c1, c2, L: 1 };
    const jeito = { folga: 0, tensao: 1.25, toque: { ha: 9, c: 0.5, f: 0 } };
    const ps = Array.from({ length: 33 }, (_, i) => em(curva, i / 32, jeito));
    emVolta(...ps, pontaDaAgulha(a, 42 * grossura(E)));
    fio(xAgulha, ps, 1.9 * grossura(E), escuro);
    agulha(xAgulha, a, M.agA.v, M.agOp.v, 42 * grossura(E));
    return ativa;
  }
  function linhaDoLogo(E: MedidasDaCena, s: number) {
    const q = logo.ponta();
    const p = E.naEtiqueta(E.logo.x + q.x * E.logo.k, E.logo.y + q.y * E.logo.k);
    const z = Math.sin(s * 46);
    M.agX.alvo = p.x + 8 + z * 3;
    M.agY.alvo = p.y + 5 + z * 4;
    M.agA.alvo = 0.62;
    const a = pt(M.agX.v, M.agY.v);
    emVolta(p, a, pontaDaAgulha(a, 42 * grossura(E)));
    fio(xAgulha, [p, pt(entre(p.x, a.x, 0.4), entre(p.y, a.y, 0.4) + 3), a], 1.8 * grossura(E), escuro);
    agulha(xAgulha, a, M.agA.v, M.agOp.v, 42 * grossura(E));
    return true;
  }
  let feito = '';
  let doCaminho: Trecho[] | null = null;
  /** O caminho até onde a linha chegou, com a agulha na ponta se ela estiver ali. */
  function desenharCaminho({ E, caminho, ponta, toque, s }: Momento, noCaminho: boolean) {
    const x = xCaminho;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.clearRect(0, 0, E.W, E.H);
    const jeito = {
      folga: M.folga.v,
      tensao: M.tensao.v,
      toque: { ha: s - toque.t, c: toque.c, f: toque.f },
    };
    let resta = ponta;
    let fim: Pt | null = null;
    let ang = 0;
    for (const t of caminho) {
      if (resta <= 0) break;
      const f = Math.min(1, resta / t.L);
      if (t.tipo === 'ponto') {
        costura(x, t, f, E.largo);
        ang = Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x);
      } else if (t.tipo !== 'dentro') {
        const fino = t.tipo === 'campo' && Math.abs(M.folga.v) > 0.01 ? 3.5 : 7;
        const n = Math.max(2, Math.ceil((t.L * f) / fino));
        const ps = Array.from({ length: n + 1 }, (_, i) => em(t, (i / n) * f, jeito));
        furo(x, ps[0]);
        fio(x, ps, 2.7 * grossura(E), escuro);
        const q = ps[Math.max(0, n - 2)];
        ang = Math.atan2(ps[n].y - q.y, ps[n].x - q.x);
      }
      fim = em(t, f, jeito);
      resta -= t.L;
    }
    if (!fim || !noCaminho) return;
    M.agX.v = M.agX.alvo = fim.x;
    M.agY.v = M.agY.alvo = fim.y;
    M.agA.v = M.agA.alvo = ang;
    agulha(x, fim, ang, M.agOp.v, 42 * grossura(E));
  }
  /** Desenha a linha até onde ela chegou. Devolve se a agulha ainda trabalha. */
  function desenharLinha(m: Momento) {
    const { E, caminho, ponta, viajando, bordandoLogo, toque, s } = m;
    const dentro = caminho.at(-1)?.tipo === 'dentro' && ponta >= total(caminho) - 0.5;
    const noNome = dentro && !viajando;
    const noCaminho = !bordandoLogo && !noNome;
    // O que muda o desenho do caminho; igual ao do último quadro, ele fica como está.
    const agora = [ponta, M.folga.v, M.tensao.v, noCaminho ? M.agOp.v : noCaminho].join();
    if (agora !== feito || caminho !== doCaminho || viajando || s - toque.t < 0.75) desenharCaminho(m, noCaminho);
    feito = agora;
    doCaminho = caminho;
    if (noCaminho) {
      emVolta();
      return false;
    }
    return bordandoLogo ? linhaDoLogo(E, s) : linhaDoNome(E, s);
  }
  return desenharLinha;
}
