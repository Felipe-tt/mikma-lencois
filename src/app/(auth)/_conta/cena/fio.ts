import { dist, pt, type Pt, type Trecho } from './caminho';

/** Como a linha, a agulha e cada ponto do bordado são desenhados no canvas. */
type Ctx = CanvasRenderingContext2D;

/** A linha solta: dois cabos torcidos, com sombra no pano. */
export function fio(x: Ctx, ps: Pt[], larg: number, escuro: boolean) {
  if (ps.length < 2) return;
  const risco = (cor: string, largura: number, dx: number, dy: number) => {
    x.strokeStyle = cor;
    x.lineWidth = largura;
    x.beginPath();
    x.moveTo(ps[0].x + dx, ps[0].y + dy);
    for (let i = 1; i < ps.length; i++) x.lineTo(ps[i].x + dx, ps[i].y + dy);
    x.stroke();
  };
  x.lineCap = 'round';
  x.lineJoin = 'round';
  risco(escuro ? 'rgba(0,0,0,.4)' : 'rgba(60,34,14,.2)', larg + 1.6, 1.1, 2.4);
  risco(escuro ? 'rgba(0,0,0,.55)' : 'rgba(60,30,10,.36)', larg, 0.6, 1.3);
  risco('#84401a', larg, 0, 0);
  risco('#b8622f', larg * 0.66, -0.2, -0.3);
  // Torção dos cabos: tracinhos em diagonal.
  x.lineCap = 'butt';
  const luz = new Path2D();
  const sombra = new Path2D();
  const passo = larg * 1.15;
  const r = larg * 0.46;
  let resto = 0;
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1];
    const b = ps[i];
    const L = dist(a, b);
    if (!L) continue;
    const ux = (b.x - a.x) / L;
    const uy = (b.y - a.y) / L;
    for (let d = resto; d < L; d += passo) {
      const cx = a.x + ux * d;
      const cy = a.y + uy * d;
      sombra.moveTo(cx - ux * 1.1 + uy * r, cy - uy * 1.1 - ux * r);
      sombra.lineTo(cx + ux * 1.1 - uy * r, cy + uy * 1.1 + ux * r);
      luz.moveTo(cx + ux * 0.6 + uy * r * 0.7, cy + uy * 0.6 - ux * r * 0.7);
      luz.lineTo(cx + ux * 2.1 - uy * r * 0.35, cy + uy * 2.1 + ux * r * 0.35);
      resto = d + passo - L;
    }
  }
  x.strokeStyle = 'rgba(92,40,14,.62)';
  x.lineWidth = 0.7;
  x.stroke(sombra);
  x.strokeStyle = 'rgba(246,192,146,.7)';
  x.lineWidth = 0.75;
  x.stroke(luz);
}

/** O furo por onde a linha sai do pano. */
export function furo(x: Ctx, p: Pt) {
  x.fillStyle = 'rgba(40,20,8,.4)';
  x.beginPath();
  x.arc(p.x, p.y, 1.8, 0, 7);
  x.fill();
}

/** Costura reta de máquina, até a fração `f` do trecho. */
export function costura(x: Ctx, s: Trecho, f: number, largo: boolean) {
  const L = dist(s.a, s.b);
  const ux = (s.b.x - s.a.x) / L;
  const uy = (s.b.y - s.a.y) / L;
  const ate = L * f;
  const cheio = largo ? 13 : 9.5;
  const vao = largo ? 5 : 4.2;
  const furos = new Path2D();
  const linhas: Array<[Pt, Pt]> = [];
  for (let d = 0, k = 0; d < ate; d += cheio + vao, k++) {
    const fim = Math.min(d + cheio, ate);
    const j = Math.sin(k * 12.9 + s.a.y) * 0.45;
    const a = pt(s.a.x + ux * d - uy * j, s.a.y + uy * d + ux * j);
    const b = pt(s.a.x + ux * fim + uy * j, s.a.y + uy * fim - ux * j);
    linhas.push([a, b]);
    for (const q of [pt(a.x - ux * 1.2, a.y - uy * 1.2), pt(b.x + ux * 1.2, b.y + uy * 1.2)]) {
      furos.moveTo(q.x + 1.5, q.y);
      furos.arc(q.x, q.y, 1.5, 0, 7);
    }
  }
  x.fillStyle = 'rgba(40,20,8,.34)';
  x.fill(furos);
  x.lineCap = 'round';
  const grupo = (cor: string, l: number, dx: number, dy: number, encurta = 0) => {
    x.strokeStyle = cor;
    x.lineWidth = l * (largo ? 1.25 : 1);
    x.beginPath();
    for (const [a, b] of linhas) {
      x.moveTo(a.x + dx + ux * encurta, a.y + dy + uy * encurta);
      x.lineTo(b.x + dx - ux * encurta, b.y + dy - uy * encurta);
    }
    x.stroke();
  };
  grupo('rgba(50,26,10,.34)', 3, 0.5, 1.5);
  grupo('#7e3c18', 2.7, 0, 0);
  grupo('#b8622f', 1.8, -0.1, -0.3, 0.6);
  grupo('rgba(243,184,136,.75)', 0.8, 0, -0.7, 2.6);
}

export function agulha(x: Ctx, p: Pt, ang: number, opacidade: number, L: number) {
  if (opacidade < 0.02) return;
  x.save();
  x.globalAlpha = opacidade;
  x.translate(p.x, p.y);
  x.rotate(ang);
  const corpo = (dy: number, cor: string | CanvasGradient) => {
    x.fillStyle = cor;
    x.beginPath();
    x.moveTo(L, dy);
    x.quadraticCurveTo(L * 0.6, dy - 1.9, 4, dy - 1.75);
    x.quadraticCurveTo(-1.6, dy - 1.5, -1.6, dy);
    x.quadraticCurveTo(-1.6, dy + 1.5, 4, dy + 1.75);
    x.quadraticCurveTo(L * 0.6, dy + 1.7, L, dy);
    x.fill();
  };
  corpo(2.6, 'rgba(30,16,6,.28)');
  const aco = x.createLinearGradient(0, -1.8, 0, 1.8);
  aco.addColorStop(0, '#f8f6f2');
  aco.addColorStop(0.42, '#c4c0ba');
  aco.addColorStop(0.6, '#7d7872');
  aco.addColorStop(1, '#a9a49d');
  corpo(0, aco);
  x.fillStyle = '#4b2a17';
  x.beginPath();
  x.ellipse(3.6, 0, 3, 0.75, 0, 0, 7);
  x.fill();
  x.restore();
}

/** Cores da linha: do fundo da volta ao brilho, a base por baixo dos pontos e o fio de luz. */
export interface Cor {
  tons: [number[], number[], number[], number[]];
  base: string;
  luz: string;
}
export const CLAY: Cor = {
  tons: [
    [92, 40, 14],
    [168, 84, 38],
    [214, 130, 78],
    [245, 192, 146],
  ],
  base: 'rgb(122,58,24)',
  luz: '255,214,174',
};
export const TINTA: Cor = {
  tons: [
    [10, 6, 3],
    [38, 25, 17],
    [84, 62, 47],
    [158, 130, 108],
  ],
  base: 'rgb(22,14,9)',
  luz: '214,190,168',
};
const PARADAS = [0, 0.45, 0.8, 1.1];
function tom(v: number, { tons }: Cor) {
  const i = Number(v >= PARADAS[1]) + Number(v >= PARADAS[2]);
  const t = Math.max(0, Math.min(1, (v - PARADAS[i]) / (PARADAS[i + 1] - PARADAS[i])));
  return `rgb(${tons[i].map((c, k) => Math.round(c + (tons[i + 1][k] - c) * t)).join()})`;
}

// Luz de cima e da esquerda.
const LX = -0.55;
const LY = -0.83;

/** Um ponto de linha: sombra, fio abaulado (o enchimento levanta o meio) e o fio de luz. */
export function desenharPonto(x: Ctx, pontos: Float32Array, i: number, larg: number, cor: Cor) {
  const x1 = pontos[i];
  const y1 = pontos[i + 1];
  const x2 = pontos[i + 2];
  const y2 = pontos[i + 3];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L;
  const uy = dy / L;
  const risco = (ax: number, ay: number, bx: number, by: number) => {
    x.beginPath();
    x.moveTo(ax, ay);
    x.lineTo(bx, by);
    x.stroke();
  };
  x.lineCap = 'round';
  if (L > larg * 2.4) {
    x.globalCompositeOperation = 'destination-over';
    x.strokeStyle = cor.base;
    x.lineWidth = larg * 3.2;
    const f = larg * 1.5;
    risco(x1 + ux * f, y1 + uy * f, x2 - ux * f, y2 - uy * f);
    x.globalCompositeOperation = 'source-over';
  }
  x.strokeStyle = 'rgba(58,24,8,.34)';
  x.lineWidth = larg * 1.15;
  risco(x1 + larg * 0.35, y1 + larg * 0.6, x2 + larg * 0.35, y2 + larg * 0.6);
  // Fio paralelo à luz fica fosco; atravessado, brilha: é o que faz o cetim mudar de tom na curva.
  const trav = Math.abs(ux * LY - uy * LX);
  const claro = 0.34 + 0.3 * trav + (pontos[i + 4] - 0.5) * 0.13;
  const ponta = (ux * LX + uy * LY) * 0.3;
  const relevo = Math.min(1, L / (larg * 5));
  const g = x.createLinearGradient(x1, y1, x2, y2);
  g.addColorStop(0, tom(claro - 0.24 * relevo - ponta * relevo, cor));
  g.addColorStop(0.2, tom(claro + 0.02 - ponta * 0.6 * relevo, cor));
  g.addColorStop(0.5 - ponta * 0.4, tom(claro + 0.2 * relevo * (0.6 + trav * 0.7), cor));
  g.addColorStop(0.82, tom(claro + 0.02 + ponta * 0.6 * relevo, cor));
  g.addColorStop(1, tom(claro - 0.24 * relevo + ponta * relevo, cor));
  x.strokeStyle = g;
  x.lineWidth = larg;
  risco(x1, y1, x2, y2);
  if (L > larg * 2.2) {
    const o = larg * 0.2 * (uy * LX - ux * LY > 0 ? 1 : -1);
    x.strokeStyle = `rgba(${cor.luz},${0.12 + 0.34 * trav})`;
    x.lineWidth = larg * 0.26;
    risco(x1 + dx * 0.22 + uy * o, y1 + dy * 0.22 - ux * o, x1 + dx * 0.74 + uy * o, y1 + dy * 0.74 - ux * o);
  }
  // Furo da agulha na ponta.
  x.fillStyle = 'rgba(48,22,8,.42)';
  x.beginPath();
  x.arc(x1 - ux * larg * 0.62, y1 - uy * larg * 0.62, larg * 0.24, 0, 7);
  x.fill();
}
