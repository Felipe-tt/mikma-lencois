import type { Medidas } from './medidas';

/** O logo de verdade, em duas tintas (o traço e a estrela), das mesmas artes do CSS. */
const carregar = (src: string) =>
  new Promise<HTMLImageElement>((ok, falhou) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = falhou;
    i.src = src;
  });
export const carregarLogo = () =>
  Promise.all([carregar('/brand/mikma-marca.svg'), carregar('/brand/mikma-estrela.svg')]);

function tingir(arte: HTMLImageElement, cor: string, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  const x = c.getContext('2d')!;
  x.drawImage(arte, 0, 0, c.width, c.height);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = cor;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

/** A marca tingida no tecido (cena/tecido.ts ilumina e dobra). */
function desenharMarca(
  { etiqueta: { w, h } }: Medidas,
  logo: Awaited<ReturnType<typeof carregarLogo>>,
  densidade: number,
  escuro: boolean,
) {
  const e = Math.min(3, Math.max(2, densidade * 1.25));
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * e);
  c.height = Math.ceil(h * e);
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.scale(e, e);
  const lw = Math.min(w, h / 0.3025);
  const lh = lw * 0.3025;
  (escuro ? ['#f6ecdf', '#e39a63'] : ['#2a180b', '#b0531f']).forEach((cor, i) => {
    x.drawImage(tingir(logo[i], cor, lw * e, lh * e), (w - lw) / 2, (h - lh) / 2, lw, lh);
  });
  // O tecido trabalha em luz linear.
  const d = x.getImageData(0, 0, c.width, c.height);
  const linear = Uint8Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2 * 255);
  for (let i = 0; i < d.data.length; i++) if (i % 4 !== 3) d.data[i] = linear[d.data[i]];
  x.putImageData(d, 0, 0);
  return c;
}

/** A etiqueta impressa, pronta para o tecido (cena/tecido.ts ilumina e dobra). */
function desenharEtiqueta(
  { etiqueta: { w, h }, largo }: Medidas,
  logo: Awaited<ReturnType<typeof carregarLogo>>,
  densidade: number,
  serifada: string,
) {
  const e = Math.min(3, Math.max(2, densidade * 1.25));
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * e);
  c.height = Math.ceil(h * e);
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.scale(e, e);
  x.fillStyle = '#fbf7ee';
  x.fillRect(0, 0, w, h);
  // As pontas dobradas para dentro, onde passa a costura.
  const ponta = largo ? 36 : Math.min(24, h * 0.16);
  for (const [topo, sinal] of [
    [0, 1],
    [h - ponta, -1],
  ]) {
    x.fillStyle = '#efe6d7';
    x.fillRect(0, topo, w, ponta);
    const y = sinal > 0 ? ponta : h - ponta;
    const g = x.createLinearGradient(0, y, 0, y + sinal * 5);
    g.addColorStop(0, 'rgb(70 45 20 / 0.3)');
    g.addColorStop(1, 'rgb(70 45 20 / 0)');
    x.fillStyle = g;
    x.fillRect(0, Math.min(y, y + sinal * 5), w, 5);
    const linha = sinal > 0 ? ponta - 9 : h - ponta + 9;
    x.lineCap = 'round';
    for (let i = 9; i < w - 10; i += 5.2) {
      for (const [cor, larg, desce] of [
        ['rgb(80 50 20 / 0.28)', 1.5, 0.7],
        ['#d9bd9a', 1.1, 0],
      ] as const) {
        x.strokeStyle = cor;
        x.lineWidth = larg;
        x.beginPath();
        x.moveTo(i, linha + desce);
        x.lineTo(i + 3.1, linha + desce);
        x.stroke();
      }
    }
  }
  const lw = w * (largo ? 0.76 : 0.82);
  const lh = lw * 0.3025;
  const ly = largo ? h * 0.24 : (h - lh) / 2 + 1;
  ['#1e1208', '#a35428'].forEach((cor, i) => {
    x.drawImage(tingir(logo[i], cor, lw * e, lh * e), (w - lw) / 2, ly, lw, lh);
  });
  if (largo) {
    x.textAlign = 'center';
    x.fillStyle = '#8a4518';
    x.font = `${w * 0.0545}px ${serifada}`;
    x.fillText('Malha 100% algodão', w / 2, h * 0.61);
    x.fillText('Feita em Blumenau, SC', w / 2, h * 0.61 + w * 0.085);
    x.fillStyle = '#6b4a34';
    x.font = `${w * 0.0385}px ${getComputedStyle(document.body).fontFamily}`;
    x.fillText('Direto da fábrica', w / 2, h * 0.61 + w * 0.165);
  }
  // O tecido trabalha em luz linear.
  const d = x.getImageData(0, 0, c.width, c.height);
  const linear = Uint8Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2 * 255);
  for (let i = 0; i < d.data.length; i++) if (i % 4 !== 3) d.data[i] = linear[d.data[i]];
  x.putImageData(d, 0, 0);
  return c;
}

/** Tela larga: a marca impressa no lençol. Celular e tablet em pé: a etiqueta costurada nele. */
export function desenharNoPano(
  m: Medidas,
  logo: Awaited<ReturnType<typeof carregarLogo>>,
  densidade: number,
  escuro: boolean,
  fonte: string,
) {
  return m.largo ? desenharMarca(m, logo, densidade, escuro) : desenharEtiqueta(m, logo, densidade, fonte);
}
