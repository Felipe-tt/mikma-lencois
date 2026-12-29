/**
 * A sombra do galho que fica entre a janela e a cama: vermelho é o galho
 * perto do pano (borda mais nítida), verde o que está longe (bem macio).
 * Desenhado aqui, sem baixar imagem; a placa de vídeo só o balança.
 */
const LADO = 768;

const sorte = (n: number) => {
  const s = Math.sin(n * 91.7 + 4.1) * 43758.5453;
  return s - Math.floor(s);
};

function folha(x: CanvasRenderingContext2D, longo: number, larg: number) {
  x.beginPath();
  x.moveTo(0, 0);
  x.bezierCurveTo(longo * 0.25, -larg, longo * 0.7, -larg * 0.9, longo, 0);
  x.bezierCurveTo(longo * 0.7, larg * 0.8, longo * 0.25, larg, 0, 0);
  x.fill();
}

/** Um ramo que afina e curva, com folhas aos pares e ramos menores. */
function ramo(
  x: CanvasRenderingContext2D,
  px: number,
  py: number,
  ang: number,
  longo: number,
  n: number,
  nivel: number,
) {
  const passos = Math.round(longo / 13);
  let a = ang;
  for (let i = 0; i < passos; i++) {
    const t = i / passos;
    const [ax, ay] = [px, py];
    a += (sorte(n + i * 1.7) - 0.5) * 0.16 + 0.018 * (nivel ? -1 : 1);
    px += Math.cos(a) * 13;
    py += Math.sin(a) * 13;
    x.lineWidth = (nivel ? 2.2 : 4.6) * (1 - t * 0.75);
    x.beginPath();
    x.moveTo(ax, ay);
    x.lineTo(px, py);
    x.stroke();
    if (nivel === 0 && i > 3 && i % 5 === 2) {
      const lado = i % 2 ? 1 : -1;
      ramo(x, px, py, a + lado * (0.55 + sorte(n + i) * 0.3), longo * (0.52 - t * 0.28), n + i * 3 + 1, 1);
    }
    if (i > 1 && i % 2) {
      for (const lado of [-1, 1]) {
        const s = sorte(n + i * 5.3 + lado);
        if (s < 0.36) continue;
        x.save();
        x.translate(px, py);
        x.rotate(a + lado * (0.5 + s * 0.55));
        const tam = (58 + s * 40) * (1 - t * 0.35);
        folha(x, tam, tam * (0.15 + s * 0.06));
        x.restore();
      }
    }
  }
}

function camada(cor: string, ramos: number[][], encolhe: number) {
  const c = document.createElement('canvas');
  c.width = c.height = LADO;
  const x = c.getContext('2d')!;
  x.fillStyle = x.strokeStyle = cor;
  x.lineCap = 'round';
  for (const [px, py, a, l, n] of ramos) ramo(x, px * LADO, py * LADO, a, l * LADO, n, 0);
  // Diminuir e esticar de volta borra em qualquer navegador (o Safari não tem filter no canvas).
  const p = document.createElement('canvas');
  p.width = p.height = Math.round(LADO / encolhe);
  const y = p.getContext('2d')!;
  y.imageSmoothingQuality = 'high';
  y.drawImage(c, 0, 0, p.width, p.height);
  return p;
}

export function desenharFolhas() {
  const c = document.createElement('canvas');
  c.width = c.height = LADO;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, LADO, LADO);
  x.globalCompositeOperation = 'lighter';
  x.imageSmoothingQuality = 'high';
  const longe = [
    [1.02, 0.12, 2.9, 0.8, 40],
    [1.02, 0.86, 3.3, 0.6, 71],
  ];
  const perto = [
    [1.03, -0.02, 2.86, 0.92, 3],
    [1.03, 0.74, 3.02, 0.5, 29],
  ];
  x.drawImage(camada('#0f0', longe, 13), 0, 0, LADO, LADO);
  x.drawImage(camada('#f00', perto, 3.4), 0, 0, LADO, LADO);
  return c;
}
